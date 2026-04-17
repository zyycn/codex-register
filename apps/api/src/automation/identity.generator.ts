import { randomUUID } from "crypto";

import type { AutomationIdentity } from "./automation.types";

let fakerModulePromise: Promise<any> | null = null;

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

async function loadFakerModule(): Promise<any> {
  fakerModulePromise ??= import("@faker-js/faker");
  return fakerModulePromise;
}

function generateHumanPassword(faker: any): string {
  const left = fitWord(capitalizeWord(faker.word.adjective()), 4, 6);
  const right = fitWord(capitalizeWord(faker.word.noun()), 4, 6);
  const suffix = String(faker.number.int({ min: 100, max: 9999 }));
  const symbol = faker.helpers.arrayElement(["!", "@", "#", "$"]);
  const shapes = [
    () => `${left}${right}${suffix}${symbol}`,
    () => `${left}${suffix}${right}${symbol}`,
    () => `${left}${symbol}${right}${suffix}`,
    () => `${left}${right}${symbol}${suffix}`,
  ];
  return faker.helpers.arrayElement(shapes)();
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
