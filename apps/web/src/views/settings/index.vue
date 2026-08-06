<script setup lang="ts">
import AppPageFrame from "@/components/page/AppPageFrame.vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import AppSegmentedControl from "@/components/page/AppSegmentedControl.vue";
import BaseNotification from "@/components/ui/BaseNotification.vue";
import MailSettingsCard from "./components/MailSettingsCard.vue";
import NodeProxySettingsCard from "./components/NodeProxySettingsCard.vue";
import ScheduleSettingsCard from "./components/ScheduleSettingsCard.vue";
import SmsSettingsCard from "./components/SmsSettingsCard.vue";
import Sub2ApiSettingsCard from "./components/Sub2ApiSettingsCard.vue";
import { useSettingsPage } from "./use-settings-page";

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
  smsCodeGgCountriesLoading,
  smsCodeGgServicesLoading,
  smsCodeGgProductsLoading,
  smsCodeGgOperatorsLoading,
  smsPoolCountriesLoading,
  smsPoolServicesLoading,
  smsPoolPoolsLoading,
  smsBowerCountriesLoading,
  grizzlySmsCountriesLoading,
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
} = useSettingsPage();
</script>

<template>
  <AppPageFrame :content-mode="activeSection === 'nodeProxy' ? 'fill' : 'scroll'">
    <template #header>
      <AppPageHeader
        eyebrow="启动前准备"
        title="运行配置"
        description="邮件、短信、交付、代理与定时任务分别保存；修改一类配置不会覆盖其他设置。"
      />

      <AppSegmentedControl
        :model-value="activeSection"
        :items="sectionTabs"
        aria-label="配置类别"
        @update:model-value="selectSection(normalizeSettingsSection($event))"
      />
    </template>

    <section class="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">
      <div v-if="activeSection === 'mail'" class="w-full min-w-0">
        <MailSettingsCard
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
    </section>

    <BaseNotification
      :open="Boolean(notice)"
      :title="notice?.title || ''"
      :message="notice?.message || ''"
      :variant="notice?.variant || 'success'"
      @close="hideNotice"
    />
  </AppPageFrame>
</template>
