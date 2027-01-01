import { exec } from "herdr";
import { parsePrice, priceKey, regionOf } from "./model.js";

const EVERY = 6 * 3600000;
const TENANCY = { default: "Shared", dedicated: "Dedicated", host: "Host" };
const prices = new Map(); // priceKey → { rate, at }

// What an instance costs an hour in dollars, without its disks, address and traffic; null until known.
export const hourly = (i) => prices.get(priceKey(i))?.rate ?? null;

async function spotPrice(i, aws) {
  const r = await aws("ec2", "describe-spot-price-history", "--region", regionOf(i.zone), "--instance-types", i.type, "--availability-zone", i.zone,
    "--product-descriptions", "Linux/UNIX", "--start-time", new Date().toISOString(), "--query", "SpotPriceHistory[0].SpotPrice");
  return Number(JSON.parse(r.stdout)) || null;
}

async function listPrice(i, aws) {
  const filters = { instanceType: i.type, regionCode: regionOf(i.zone), operation: i.op, tenancy: TENANCY[i.tenancy] ?? "Shared", capacitystatus: "Used", marketoption: "OnDemand" };
  const r = await aws("pricing", "get-products", "--region", "us-east-1", "--service-code", "AmazonEC2", "--query", "PriceList",
    "--filters", ...Object.entries(filters).map(([field, value]) => `Type=TERM_MATCH,Field=${field},Value=${value}`));
  return parsePrice(r.stdout);
}

// Asks AWS for the prices of these running instances that are due. Both answers are free.
export async function readPrices(list, profile) {
  const aws = (...args) => exec("aws", [...args, "--profile", profile, "--output", "json"], { timeout: 30000 });
  const due = list.filter((i) => i.state === "running" && i.op && Date.now() - (prices.get(priceKey(i))?.at ?? 0) > EVERY);
  await Promise.all([...new Map(due.map((i) => [priceKey(i), i])).values()].map(async (i) => {
    const rate = await (i.spot ? spotPrice : listPrice)(i, aws).catch(() => null);
    prices.set(priceKey(i), { rate, at: Date.now() });
  }));
}
