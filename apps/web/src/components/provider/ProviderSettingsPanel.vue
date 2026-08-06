<script setup lang="ts">
import ProviderSettingsNavigation from "@/components/provider/ProviderSettingsNavigation.vue";
import BaseNotification from "@/components/ui/BaseNotification.vue";
import MailSettingsCard from "@/views/settings/components/MailSettingsCard.vue";
import NodeProxySettingsCard from "@/views/settings/components/NodeProxySettingsCard.vue";
import ScheduleSettingsCard from "@/views/settings/components/ScheduleSettingsCard.vue";
import SmsSettingsCard from "@/views/settings/components/SmsSettingsCard.vue";
import Sub2ApiSettingsCard from "@/views/settings/components/Sub2ApiSettingsCard.vue";
import { useSettingsPage } from "@/views/settings/use-settings-page";

const props = defineProps<{
  providerId: "openai" | "grok";
}>();

const {
  activeSection,
  sectionTabs,
  normalizeSettingsSection,
  selectSection,
  integrationSettings,
  scheduleSettings,
  nodeProxySettings,
  savingMail,
  savingSms,
  savingSub2Api,
  savingSchedule,
  savingNodeProxy,
  smsCodeGgCountries,
  smsCodeGgServices,
  smsCodeGgProducts,
  smsCodeGgOperators,
  heroSmsCountries,
  heroSmsOperators,
  smsPoolCountries,
  smsPoolServices,
  smsPoolPools,
  smsBowerCountries,
  grizzlySmsCountries,
  heroSmsCountriesLoading,
  heroSmsOperatorsLoading,
  smsPoolCountriesLoading,
  smsPoolServicesLoading,
  smsPoolPoolsLoading,
  smsBowerCountriesLoading,
  grizzlySmsCountriesLoading,
  smsCodeGgCountriesLoading,
  smsCodeGgServicesLoading,
  smsCodeGgProductsLoading,
  smsCodeGgOperatorsLoading,
  sub2ApiGroups,
  sub2ApiGroupsLoading,
  nodeProxySelectors,
  nodeProxySelectorsLoading,
  nodeProxyNodesLoading,
  nodeProxyDelays,
  testingAllNodeProxies,
  testingNodeNames,
  notice,
  hideNotice,
  handleIntegrationSettingsUpdate,
  saveIntegrationSettings,
  loadSub2ApiGroups,
  saveScheduleSettings,
  saveNodeProxySettings,
  loadNodeProxySelectors,
  loadNodeProxyNodes,
  handleNodeProxySelectorChange,
  testAllNodeProxyDelays,
  testNodeProxyDelay,
} = useSettingsPage(props.providerId);
</script>

<template>
  <section class="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">
    <div
      class="grid w-full min-w-0 gap-5 pb-2 lg:grid-cols-[minmax(0,1fr)_13.5rem] xl:gap-6"
      :class="activeSection === 'nodeProxy' ? 'h-full lg:items-stretch' : 'lg:items-start'"
    >
      <ProviderSettingsNavigation
        :model-value="activeSection"
        :items="sectionTabs"
        class="lg:hidden"
        @update:model-value="selectSection(normalizeSettingsSection($event))"
      />

      <div class="min-h-0 min-w-0" :class="activeSection === 'nodeProxy' ? 'h-full' : ''">
        <div v-if="activeSection === 'mail'" class="w-full min-w-0">
          <MailSettingsCard
            :provider-id="props.providerId"
            :model-value="integrationSettings"
            :saving="savingMail"
            @update:model-value="handleIntegrationSettingsUpdate"
            @save="saveIntegrationSettings('mail')"
          />
        </div>
        <div v-else-if="activeSection === 'sms'" class="w-full min-w-0">
          <SmsSettingsCard
            :model-value="integrationSettings"
            :sms-code-gg-countries="smsCodeGgCountries"
            :sms-code-gg-services="smsCodeGgServices"
            :sms-code-gg-products="smsCodeGgProducts"
            :sms-code-gg-operators="smsCodeGgOperators"
            :hero-sms-countries="heroSmsCountries"
            :hero-sms-operators="heroSmsOperators"
            :sms-pool-countries="smsPoolCountries"
            :sms-pool-services="smsPoolServices"
            :sms-pool-pools="smsPoolPools"
            :sms-bower-countries="smsBowerCountries"
            :grizzly-sms-countries="grizzlySmsCountries"
            :hero-sms-countries-loading="heroSmsCountriesLoading"
            :hero-sms-operators-loading="heroSmsOperatorsLoading"
            :sms-code-gg-countries-loading="smsCodeGgCountriesLoading"
            :sms-code-gg-services-loading="smsCodeGgServicesLoading"
            :sms-code-gg-products-loading="smsCodeGgProductsLoading"
            :sms-code-gg-operators-loading="smsCodeGgOperatorsLoading"
            :sms-pool-countries-loading="smsPoolCountriesLoading"
            :sms-pool-services-loading="smsPoolServicesLoading"
            :sms-pool-pools-loading="smsPoolPoolsLoading"
            :sms-bower-countries-loading="smsBowerCountriesLoading"
            :grizzly-sms-countries-loading="grizzlySmsCountriesLoading"
            :saving="savingSms"
            @update:model-value="handleIntegrationSettingsUpdate"
            @save="saveIntegrationSettings('sms')"
          />
        </div>
        <div v-else-if="activeSection === 'delivery'" class="w-full min-w-0">
          <Sub2ApiSettingsCard
            :provider-id="props.providerId"
            :model-value="integrationSettings"
            :saving="savingSub2Api"
            :groups="sub2ApiGroups"
            :loading-groups="sub2ApiGroupsLoading"
            @update:model-value="handleIntegrationSettingsUpdate"
            @load-groups="loadSub2ApiGroups"
            @save="saveIntegrationSettings('delivery')"
          />
        </div>
        <div v-else-if="activeSection === 'schedule'" class="w-full min-w-0">
          <ScheduleSettingsCard
            :provider-id="props.providerId"
            :model-value="scheduleSettings"
            :saving="savingSchedule"
            @update:model-value="scheduleSettings = $event"
            @save="saveScheduleSettings"
          />
        </div>
        <div v-else class="flex min-h-0 w-full min-w-0 flex-1">
          <NodeProxySettingsCard
            :model-value="nodeProxySettings"
            :saving="savingNodeProxy"
            :loading-selectors="nodeProxySelectorsLoading"
            :loading-nodes="nodeProxyNodesLoading"
            :testing-all-nodes="testingAllNodeProxies"
            :testing-node-names="testingNodeNames"
            :selectors="nodeProxySelectors"
            :node-delays="nodeProxyDelays"
            @update:model-value="nodeProxySettings = $event"
            @load-selectors="loadNodeProxySelectors"
            @load-nodes="loadNodeProxyNodes"
            @selector-change="handleNodeProxySelectorChange"
            @test-all-nodes="testAllNodeProxyDelays"
            @test-node="testNodeProxyDelay"
            @save="saveNodeProxySettings"
          />
        </div>
      </div>

      <ProviderSettingsNavigation
        :model-value="activeSection"
        :items="sectionTabs"
        class="hidden lg:sticky lg:top-0 lg:block"
        @update:model-value="selectSection(normalizeSettingsSection($event))"
      />
    </div>

    <BaseNotification
      :open="Boolean(notice)"
      :title="notice?.title || ''"
      :message="notice?.message || ''"
      :variant="notice?.variant || 'success'"
      @close="hideNotice"
    />
  </section>
</template>
