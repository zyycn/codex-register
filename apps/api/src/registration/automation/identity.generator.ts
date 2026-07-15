import { randomUUID } from "crypto";

import type { AutomationIdentity } from "./automation.types";

type FakerModule = Awaited<ReturnType<typeof importFakerModule>>;
type FakerLike = InstanceType<FakerModule["Faker"]>;

let fakerModulePromise: ReturnType<typeof importFakerModule> | null = null;

export async function generateIdentity(): Promise<AutomationIdentity> {
  const seed = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  return generateIdentityFromSeed(seed);
}

export async function generateIdentityFromSeed(seed: string): Promise<AutomationIdentity> {
  const { Faker, en_US, en, base } = await loadFakerModule();
  const faker = new Faker({ locale: [en_US, en, base] });
  faker.seed(hashSeed(seed));

  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();
  const birthdate = faker.date.birthdate({ min: 18, max: 40, mode: "age" });
  const birthdateIso = birthdate.toISOString().slice(0, 10);
  const age = calculateAge(birthdateIso);
  const emailSlug = sanitizeLocalPart(`${firstName}.${lastName}`);
  const suffix = hashSeed(`${seed}:email`).toString(36).slice(-4);

  return {
    email: `${emailSlug}.${suffix}.${seed.slice(-6)}@example.com`,
    password: generateHumanPassword(faker),
    firstName,
    lastName,
    name: `${firstName} ${lastName}`,
    birthdate: birthdateIso,
    age: String(age),
  };
}

async function loadFakerModule(): Promise<FakerModule> {
  fakerModulePromise ??= importFakerModule();
  return fakerModulePromise;
}

async function importFakerModule() {
  return import("@faker-js/faker");
}

function generateHumanPassword(faker: FakerLike): string {
  const left = fitWord(capitalizeWord(faker.word.adjective()), 4, 5);
  const right = fitWord(capitalizeWord(faker.word.noun()), 4, 5);
  const digits = String(faker.number.int({ min: 10, max: 999 })).padStart(2, "0");
  const symbol = faker.helpers.arrayElement(["!", "@", "#", "$", "%", "&"]);
  const segments = faker.helpers.arrayElement([
    `${left}${right}${digits}${symbol}`,
    `${left}${symbol}${right}${digits}`,
    `${left}${digits}${right}${symbol}`,
    `${left}${right}${symbol}${digits}`,
  ]);

  return normalizePasswordLength(segments, faker);
}

function sanitizeLocalPart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ".");
}

function capitalizeWord(value: string): string {
  const normalized = String(value || "").replace(/[^a-zA-Z0-9]/g, "");
  if (!normalized) {
    return "Atlas";
  }
  return normalized.slice(0, 1).toUpperCase() + normalized.slice(1).toLowerCase();
}

function fitWord(value: string, minLength: number, maxLength: number): string {
  const normalized = String(value || "");
  const sliced = normalized.slice(0, maxLength);
  if (sliced.length >= minLength) {
    return sliced;
  }
  return `${sliced}${"x".repeat(minLength - sliced.length)}`;
}

function normalizePasswordLength(password: string, faker: FakerLike): string {
  const minLength = 13;
  const maxLength = 15;
  let next = String(password || "");

  while (next.length < minLength) {
    next += faker.helpers.arrayElement(["7", "8", "9", "!", "@", "#", "$", "%", "&"]);
  }

  if (next.length > maxLength) {
    next = next.slice(0, maxLength);
  }

  if (!/[A-Z]/.test(next)) {
    next = `A${next.slice(1)}`;
  }
  if (!/[a-z]/.test(next)) {
    next = `${next.slice(0, -1)}z`;
  }
  if (!/\d/.test(next)) {
    next = `${next.slice(0, -1)}7`;
  }
  if (!/[!@#$%&]/.test(next)) {
    next = `${next.slice(0, -1)}!`;
  }

  return next;
}

function hashSeed(input: string): number {
  let hash = 2166136261;

  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

function calculateAge(birthdate: string): number {
  const today = new Date();
  const birthday = new Date(`${birthdate}T00:00:00Z`);
  let age = today.getUTCFullYear() - birthday.getUTCFullYear();
  const monthDelta = today.getUTCMonth() - birthday.getUTCMonth();
  const dayDelta = today.getUTCDate() - birthday.getUTCDate();

  if (monthDelta < 0 || (monthDelta === 0 && dayDelta < 0)) {
    age -= 1;
  }

  return age;
}
