// Stampede ticket seat service.
// Holds seats while a buyer checks out on Square, then marks them sold once Square shows the order paid.
// One Durable Object per event keeps every seat change in order, so two buyers can never get the same seat.
import { EVENT_ID, SEATS, PRESOLD, ENTREES } from "./event.js";

const MAX_SEATS = 10;          // per order
const MAX_HOLDS_PER_IP = 2;    // open checkouts per visitor
const CHECK_EVERY_MS = 20_000; // how often open holds are checked against Square

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const stub = env.SEATS.get(env.SEATS.idFromName(EVENT_ID));
    const res = await stub.fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  }
};

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim());
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0] || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
});

export class SeatBook {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.store = ctx.storage;
  }

  // ---------- state ----------
  async load() {
    let sold = await this.store.get("sold");
    if (!sold) {
      sold = {};
      for (const s of PRESOLD) sold[s] = { by: "presold", at: Date.now() };
      await this.store.put("sold", sold);
    }
    const holds = (await this.store.get("holds")) || {};
    return { sold, holds };
  }
  async save(state) { await this.store.put({ sold: state.sold, holds: state.holds }); }
  heldSeats(holds) { return Object.values(holds).flatMap(h => h.seats); }

  // ---------- routing ----------
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (request.method === "GET" && path === "/seats") return await this.getSeats();
      if (request.method === "POST" && path === "/checkout") return await this.checkout(request);
      if (request.method === "GET" && path.startsWith("/order/")) return await this.orderStatus(path.slice(7));
      if (path === "/admin") return await this.admin(request);
      if (path === "/" ) return json({ ok: true, event: EVENT_ID });
      return json({ error: "Not found" }, 404);
    } catch (e) {
      console.error(e && e.stack || e);
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  }

  async getSeats() {
    const { sold, holds } = await this.load();
    return json({ sold: Object.keys(sold), held: this.heldSeats(holds) });
  }

  async checkout(request) {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
    const seats = [...new Set((body.seats || []).map(s => String(s).toUpperCase().trim()))];
    const entrees = body.entrees || {};
    if (!seats.length) return json({ error: "Pick at least one seat." }, 400);
    if (seats.length > MAX_SEATS) return json({ error: `You can buy up to ${MAX_SEATS} seats per order.` }, 400);
    const bad = seats.filter(s => !SEATS.has(s));
    if (bad.length) return json({ error: "Unknown seat: " + bad.join(", ") }, 400);
    const missing = seats.filter(s => !ENTREES[entrees[s]]);
    if (missing.length) return json({ error: "Pick an entrée for seat " + missing.join(", ") + "." }, 400);

    // Reserve the seats before any network call, so a second buyer can't slip in.
    const state = await this.load();
    const taken = seats.filter(s => state.sold[s] || this.heldSeats(state.holds).includes(s));
    if (taken.length) return json({ error: "Sorry, someone just took " + taken.join(", ") + ".", taken }, 409);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (Object.values(state.holds).filter(h => h.ip === ip).length >= MAX_HOLDS_PER_IP)
      return json({ error: "You already have seats waiting at checkout. Finish that order or wait a few minutes." }, 429);

    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
    const expires = Date.now() + Number(this.env.HOLD_MINUTES || 15) * 60_000;
    state.holds[id] = { seats, ip, expires, created: Date.now() };
    await this.save(state);
    await this.ensureAlarm();

    let link;
    try {
      link = await this.createPaymentLink(id, seats, entrees);
    } catch (e) {
      console.error("Square payment link failed", e && e.message);
      const s2 = await this.load(); delete s2.holds[id]; await this.save(s2);
      return json({ error: "We couldn't start checkout. Please try again, or call (925) 200-8783." }, 502);
    }
    const s3 = await this.load();
    if (!s3.holds[id]) return json({ error: "Your hold ran out. Please pick again." }, 409);
    Object.assign(s3.holds[id], { orderId: link.order_id, linkId: link.id, url: link.url });
    await this.save(s3);
    return json({ hold: id, url: link.url, expires });
  }

  async orderStatus(id) {
    await this.checkHolds(id);
    const { sold, holds } = await this.load();
    if (holds[id]) return json({ status: "pending", seats: holds[id].seats });
    const mine = Object.entries(sold).filter(([, v]) => v.hold === id).map(([k]) => k);
    if (mine.length) return json({ status: "paid", seats: mine });
    return json({ status: "expired" });
  }

  // ---------- staff tools ----------
  async admin(request) {
    const key = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!this.env.ADMIN_KEY || key !== this.env.ADMIN_KEY) return json({ error: "Not allowed" }, 401);
    const state = await this.load();
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const sell = (body.sell || []).map(s => String(s).toUpperCase()).filter(s => SEATS.has(s));
      const release = (body.release || []).map(s => String(s).toUpperCase());
      for (const s of sell) state.sold[s] = { by: "staff", note: body.note || "", at: Date.now() };
      for (const s of release) delete state.sold[s];
      await this.save(state);
    }
    return json({ sold: state.sold, holds: state.holds, open: SEATS.size - Object.keys(state.sold).length });
  }

  // ---------- Square ----------
  async square(method, path, body) {
    const res = await fetch(this.env.SQUARE_API + path, {
      method,
      headers: {
        "Authorization": "Bearer " + this.env.SQUARE_ACCESS_TOKEN,
        "Square-Version": "2025-01-23",
        "Content-Type": "application/json"
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Square ${method} ${path} ${res.status}: ${JSON.stringify(data.errors || data)}`);
    return data;
  }

  async createPaymentLink(holdId, seats, entrees) {
    const sorted = [...seats].sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
    const data = await this.square("POST", "/v2/online-checkout/payment-links", {
      idempotency_key: holdId,
      description: "NYE seats " + sorted.join(", "),
      order: {
        location_id: this.env.SQUARE_LOCATION_ID,
        reference_id: holdId,
        line_items: sorted.map(s => ({
          catalog_object_id: this.env.SQUARE_TICKET_VARIATION_ID,
          quantity: "1",
          note: "Seat " + s + " - " + ENTREES[entrees[s]].name,
          modifiers: [{ catalog_object_id: ENTREES[entrees[s]].id, quantity: "1" }]
        })),
        metadata: { hold: holdId, seats: sorted.join(",") },
        pricing_options: { auto_apply_taxes: true }
      },
      checkout_options: {
        redirect_url: this.env.RETURN_URL + "&hold=" + holdId,
        ask_for_shipping_address: false
      },
      payment_note: "NYE seats " + sorted.join(", ")
    });
    return data.payment_link;
  }

  isPaid(order) {
    if (!order) return false;
    if (order.state === "COMPLETED") return true;
    const due = order.net_amount_due_money ? order.net_amount_due_money.amount : null;
    return Array.isArray(order.tenders) && order.tenders.length > 0 && due === 0;
  }

  // Check open holds against Square: paid ones become sold, expired unpaid ones are released.
  async checkHolds(onlyId) {
    const state = await this.load();
    const ids = onlyId ? (state.holds[onlyId] ? [onlyId] : []) : Object.keys(state.holds);
    const now = Date.now();
    const results = {};
    for (const id of ids) {
      const h = state.holds[id];
      let paid = false;
      if (h.orderId) {
        try { paid = this.isPaid((await this.square("GET", "/v2/orders/" + h.orderId)).order); }
        catch (e) { console.error("order check failed", e && e.message); continue; }
      }
      if (paid) results[id] = "paid";
      else if (now > h.expires) {
        if (h.linkId) {
          try { await this.square("DELETE", "/v2/online-checkout/payment-links/" + h.linkId); }
          catch (e) { console.error("link delete failed", e && e.message); }
          // one last look, in case they paid while we were deleting the link
          try { if (this.isPaid((await this.square("GET", "/v2/orders/" + h.orderId)).order)) { results[id] = "paid"; continue; } }
          catch (e) { continue; }
        }
        results[id] = "expired";
      }
    }
    if (!Object.keys(results).length) return;
    const fresh = await this.load();
    for (const [id, r] of Object.entries(results)) {
      const h = fresh.holds[id];
      if (!h) continue;
      if (r === "paid") for (const s of h.seats) fresh.sold[s] = { by: "online", hold: id, order: h.orderId, at: Date.now() };
      delete fresh.holds[id];
    }
    await this.save(fresh);
  }

  async ensureAlarm() {
    const cur = await this.store.getAlarm();
    if (!cur) await this.store.setAlarm(Date.now() + CHECK_EVERY_MS);
  }

  async alarm() {
    await this.checkHolds();
    const { holds } = await this.load();
    if (Object.keys(holds).length) await this.store.setAlarm(Date.now() + CHECK_EVERY_MS);
  }
}
