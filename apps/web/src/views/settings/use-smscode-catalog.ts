import { shallowRef, type Ref } from "vue";
import {
  getSmsCodeGgCountries,
  getSmsCodeGgOperators,
  getSmsCodeGgProducts,
  getSmsCodeGgServices,
} from "@/api/settings";
import type {
  IntegrationSettings,
  SmsCodeGgCountry,
  SmsCodeGgOperator,
  SmsCodeGgProduct,
  SmsCodeGgService,
} from "@/api/settings/type";

export function useSmsCodeGgCatalog(
  settings: Ref<IntegrationSettings>,
  providerId?: "openai" | "grok",
) {
  const countries = shallowRef<SmsCodeGgCountry[]>([]);
  const services = shallowRef<SmsCodeGgService[]>([]);
  const products = shallowRef<SmsCodeGgProduct[]>([]);
  const operators = shallowRef<SmsCodeGgOperator[]>([]);
  const countriesLoading = shallowRef(false);
  const servicesLoading = shallowRef(false);
  const productsLoading = shallowRef(false);
  const operatorsLoading = shallowRef(false);
  let servicesRequestId = 0;
  let productsRequestId = 0;
  let operatorsRequestId = 0;

  function canLoadCatalog(): boolean {
    return settings.value.smsProvider === "smscode"
      && Boolean(String(settings.value.smsCodeGgApiKey || "").trim());
  }

  async function loadCountries(): Promise<void> {
    if (!canLoadCatalog()) {
      countries.value = [];
      return;
    }
    countriesLoading.value = true;
    try {
      countries.value = (await getSmsCodeGgCountries(providerId)).countries;
    }
    catch {
      countries.value = [];
    }
    finally {
      countriesLoading.value = false;
    }
  }

  async function loadServices(): Promise<void> {
    const requestId = servicesRequestId + 1;
    servicesRequestId = requestId;
    const countryId = Number(settings.value.smsCodeGgCountryId || 0);
    if (!canLoadCatalog() || !countryId) {
      services.value = [];
      return;
    }
    servicesLoading.value = true;
    try {
      const response = await getSmsCodeGgServices({ country: countryId }, providerId);
      if (requestId === servicesRequestId) {
        services.value = response.services;
      }
    }
    catch {
      if (requestId === servicesRequestId) {
        services.value = [];
      }
    }
    finally {
      if (requestId === servicesRequestId) {
        servicesLoading.value = false;
      }
    }
  }

  async function loadProducts(): Promise<void> {
    const requestId = productsRequestId + 1;
    productsRequestId = requestId;
    const countryId = Number(settings.value.smsCodeGgCountryId || 0);
    const platformId = Number(settings.value.smsCodeGgPlatformId || 0);
    if (!canLoadCatalog() || !countryId || !platformId) {
      products.value = [];
      return;
    }
    productsLoading.value = true;
    try {
      const response = await getSmsCodeGgProducts({ country: countryId, platform: platformId }, providerId);
      if (requestId === productsRequestId) {
        products.value = response.products;
      }
    }
    catch {
      if (requestId === productsRequestId) {
        products.value = [];
      }
    }
    finally {
      if (requestId === productsRequestId) {
        productsLoading.value = false;
      }
    }
  }

  async function loadOperators(): Promise<void> {
    const requestId = operatorsRequestId + 1;
    operatorsRequestId = requestId;
    const countryId = Number(settings.value.smsCodeGgCountryId || 0);
    const platformId = Number(settings.value.smsCodeGgPlatformId || 0);
    if (!canLoadCatalog() || !countryId || !platformId) {
      operators.value = [];
      return;
    }
    operatorsLoading.value = true;
    try {
      const response = await getSmsCodeGgOperators({ country: countryId, platform: platformId }, providerId);
      if (requestId === operatorsRequestId) {
        operators.value = response.operators;
      }
    }
    catch {
      if (requestId === operatorsRequestId) {
        operators.value = [];
      }
    }
    finally {
      if (requestId === operatorsRequestId) {
        operatorsLoading.value = false;
      }
    }
  }

  async function loadCatalog(): Promise<void> {
    await loadCountries();
    await loadServices();
    await Promise.all([loadProducts(), loadOperators()]);
  }

  return {
    countries,
    services,
    products,
    operators,
    countriesLoading,
    servicesLoading,
    productsLoading,
    operatorsLoading,
    loadCatalog,
    loadServices,
    loadProducts,
    loadOperators,
  };
}
