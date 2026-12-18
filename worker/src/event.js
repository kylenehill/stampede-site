// New Year's Eve 2026 seat list and entrée options.
// SEATS must match the seat map on nye.html.
export const EVENT_ID = "nye-2026";

const RANGES = { 1: "ABCDEFGHIJKLM", 2: "ABCDEFGHI", 3: "ABCDEFGHIJKLMNOPQRST", 4: "ABCDEFGHIJKLMNOPQRST",
  5: "ABCDEFGHIJKLMNOPQRST", 6: "ABCDEFGHIJKLMNOPQRST", 7: "AB", 8: "ABCD", 9: "ABCDEFGHIJ", 10: "ABCDEFGHIJ",
  11: "ABCD", 12: "ABCD", 13: "ABCDEF", 14: "ABCDEFGHIJKL", 15: "ABCDEF" };
export const SEATS = new Set(Object.entries(RANGES).flatMap(([t, ls]) => [...ls].map(l => t + l)));

// Seats sold before online sales started. Loaded once, when the service first runs.
export const PRESOLD = [
  ..."ABCDEFGHIJ".split("").map(l => "9" + l), ..."ABCDEFGHIJ".split("").map(l => "10" + l),
  ..."ABCDEFGHIJKL".split("").map(l => "14" + l), "5A", "5B", "5C", "5S", "5T"
];

// Square "food choice" modifiers on the NYE Party Ticket item. Upgrade prices come from Square.
export const ENTREES = {
  salmon:    { id: "WNG6LVXSLZDE3RKIJATFW6KG", name: "Salmon Meal", extra: 0 },
  scampi:    { id: "HMGHSZQERENMBNXQYTT3XRA6", name: "Shrimp Scampi", extra: 0 },
  primerib8: { id: "FYEQPIEQ7QE3XRHXI2RDI5M4", name: "Prime Rib Meal (8 oz)", extra: 0 },
  tips:      { id: "KOT6OIVNPAYD2DSDCUD6JK7P", name: "Tenderloin Tips", extra: 0 },
  alfredo:   { id: "4G3ZIIAZKKAXIA2TZ54ZXGI7", name: "Chicken Alfredo", extra: 0 },
  nysteak:   { id: "W2XZEDXX7AMO247XUECXDDUL", name: "NY Steak Meal", extra: 15 },
  ribs:      { id: "3MCRYXKLG6HPETYWEQHBUAVY", name: "1/2 Rack of Ribs", extra: 15 },
  primerib14:{ id: "YFGICOMDOZB44QZFEEYAR4RO", name: "14 oz Prime Rib Meal", extra: 20 },
  surfturf:  { id: "K3XQNXEIUKM73MOFXLXXFVL6", name: "8 oz Lobster Tail & NY Steak", extra: 20 }
};
