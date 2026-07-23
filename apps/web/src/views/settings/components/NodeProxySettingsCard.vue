<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseScrollbar from "@/components/ui/BaseScrollbar.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { NodeProxyItem, NodeProxySelector, NodeProxySettings } from "@/api/settings/type";

const props = defineProps<{
  modelValue: NodeProxySettings;
  saving: boolean;
  loadingSelectors: boolean;
  loadingNodes: boolean;
  testingAllNodes: boolean;
  testingNodeNames: string[];
  selectors: NodeProxySelector[];
  nodeDelays: Record<string, number | null>;
}>();

const emit = defineEmits<{
  "update:modelValue": [NodeProxySettings];
  save: [];
  loadSelectors: [];
  loadNodes: [];
  testAllNodes: [];
  testNode: [string];
  selectorChange: [string];
}>();

const enabledNodesCount = computed(() => {
  return props.modelValue.nodes.filter(node => node.enabled).length;
});

const selectorOptions = computed(() => {
  const options = props.selectors.map(selector => ({
    label: selector.now ? `${selector.name} -> ${selector.now}` : selector.name,
    value: selector.name,
  }));
  if (props.modelValue.selector && !options.some(option => option.value === props.modelValue.selector)) {
    return [
      { label: props.modelValue.selector, value: props.modelValue.selector },
      ...options,
    ];
  }
  return options;
});

function updateField<K extends keyof NodeProxySettings>(key: K, value: NodeProxySettings[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}

function updateSelector(value: string): void {
  emit("update:modelValue", {
    ...props.modelValue,
    selector: value,
    selectors: [value, ...props.modelValue.selectors.filter(selector => selector !== value)],
  });
  emit("selectorChange", value);
}

function updateTargetSelector(selector: string, enabled: boolean): void {
  const selectors = enabled
    ? [...props.modelValue.selectors, selector]
    : props.modelValue.selectors.filter(item => item !== selector);
  emit("update:modelValue", {
    ...props.modelValue,
    selectors: normalizeSelectors(selectors, props.modelValue.selector),
  });
}

function normalizeSelectors(selectors: string[], fallbackSelector: string): string[] {
  const fallback = String(fallbackSelector || "GLOBAL").trim() || "GLOBAL";
  const seen = new Set<string>();
  const normalized = selectors
    .map(selector => String(selector || "").trim())
    .filter((selector) => {
      if (!selector || seen.has(selector)) {
        return false;
      }
      seen.add(selector);
      return true;
    });
  return normalized.length > 0 ? normalized : [fallback];
}

function updateNode(node: NodeProxyItem, enabled: boolean): void {
  emit("update:modelValue", {
    ...props.modelValue,
    nodes: props.modelValue.nodes.map(item => item.name === node.name ? { ...item, enabled } : item),
  });
}

function removeNode(node: NodeProxyItem): void {
  emit("update:modelValue", {
    ...props.modelValue,
    nodes: props.modelValue.nodes.filter(item => item.name !== node.name),
  });
}

function clearCheckedNodes(): void {
  emit("update:modelValue", {
    ...props.modelValue,
    nodes: props.modelValue.nodes.map(node => ({ ...node, enabled: false })),
  });
}

function delayLabel(name: string): string {
  const delay = props.nodeDelays[name];
  if (delay === undefined) {
    return "—";
  }
  if (delay === null) {
    return "失败";
  }
  return `${delay}ms`;
}
</script>

<template>
  <AppSection
    class="flex h-full min-h-0 w-full flex-col"
    title="节点代理"
    description="连接 Clash 或 Mihomo 控制接口；有启用节点时随机选择，未启用或未选择时直接连接。"
    icon="icon-[mdi--transit-connection-variant]"
    padding="spacious"
    body-class="flex min-h-0 flex-1 flex-col"
  >
    <template #actions>
      <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
        保存代理设置
      </BaseButton>
    </template>

    <div class="grid min-h-0 min-w-0 flex-1 gap-3 xl:grid-cols-[minmax(17rem,21rem)_minmax(0,1fr)]">
      <AppSubsection
        class="min-h-0"
        title="连接配置"
        description="设置控制接口、认证信息和需要同步切换的策略组。"
        icon="icon-[mdi--connection]"
        body-class="grid min-w-0 content-start gap-4"
      >
        <label class="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-(--ui-radius-sm) bg-surface px-3 py-2 shadow-ui-soft">
          <BaseCheckbox
            bare
            :model-value="props.modelValue.enabled"
            @update:model-value="updateField('enabled', Boolean($event))"
          />
          <span class="text-sm font-medium text-foreground">启用节点代理</span>
        </label>

        <AppFormField label="控制接口" for="node-proxy-controller-url">
            <BaseInput
              id="node-proxy-controller-url"
              :model-value="props.modelValue.controllerUrl"
              placeholder="http://127.0.0.1:9090"
              @update:model-value="updateField('controllerUrl', String($event))"
            />
        </AppFormField>

        <AppFormField label="主要策略组" for="node-proxy-selector">
          <div class="flex min-w-0 gap-2">
            <BaseSelect
              id="node-proxy-selector"
              :model-value="props.modelValue.selector"
              class="min-w-0 flex-1"
              :options="selectorOptions"
              searchable
              search-placeholder="搜索策略组…"
              @update:model-value="updateSelector(String($event))"
            />
            <BaseButton variant="outline" :loading="props.loadingSelectors" @click="emit('loadSelectors')">
              拉取
            </BaseButton>
          </div>
        </AppFormField>

        <div class="min-w-0">
          <div class="text-xs font-semibold text-foreground-soft">同步应用到</div>
          <div class="mt-1.5 h-48 overflow-hidden rounded-(--ui-radius-sm) bg-surface shadow-ui-inset">
            <BaseScrollbar track-inset="default" view-class="p-1.5">
              <label
                v-for="selector in props.selectors"
                :key="selector.name"
                class="flex min-w-0 cursor-pointer items-start gap-2 rounded-(--ui-radius-xs) px-2 py-1.5 hover:bg-control-hover"
              >
                <BaseCheckbox
                  bare
                  class="mt-0.5"
                  :model-value="props.modelValue.selectors.includes(selector.name)"
                  @update:model-value="updateTargetSelector(selector.name, Boolean($event))"
                />
                <span class="min-w-0 flex-1 break-all text-xs leading-5 text-foreground">
                  {{ selector.now ? `${selector.name} → ${selector.now}` : selector.name }}
                </span>
              </label>
              <div v-if="props.selectors.length === 0" class="px-2 py-3 text-xs text-foreground-muted">
                先填写控制接口并拉取策略组。
              </div>
            </BaseScrollbar>
          </div>
        </div>

        <AppFormField label="控制密钥" for="node-proxy-secret">
            <BaseInput
              id="node-proxy-secret"
              :model-value="props.modelValue.secret"
              type="password"
              placeholder="Clash external-controller secret"
              @update:model-value="updateField('secret', String($event))"
            />
        </AppFormField>
      </AppSubsection>

      <AppSubsection
        class="min-h-0"
        title="节点池"
        :description="`已启用 ${enabledNodesCount} / ${props.modelValue.nodes.length}；每轮任务从勾选节点中随机选择。`"
        icon="icon-[mdi--server-network]"
        body-class="flex min-h-0 flex-1 flex-col"
      >
        <template #actions>
            <BaseButton
              size="sm"
              variant="outline"
              :disabled="enabledNodesCount === 0"
              @click="clearCheckedNodes"
            >
              清除勾选
            </BaseButton>
            <BaseButton
              size="sm"
              variant="outline"
              :disabled="props.modelValue.nodes.length === 0"
              :loading="props.testingAllNodes"
              @click="emit('testAllNodes')"
            >
              一键测速
            </BaseButton>
            <BaseButton size="sm" variant="outline" :loading="props.loadingNodes" @click="emit('loadNodes')">
              拉取节点
            </BaseButton>
        </template>

        <div
          v-if="props.modelValue.nodes.length"
          class="min-h-0 flex-1 overflow-hidden rounded-(--ui-radius-sm) bg-surface shadow-ui-inset"
        >
          <BaseScrollbar track-inset="default">
            <div
              v-for="(node, index) in props.modelValue.nodes"
              :key="node.name"
              class="flex min-w-0 items-center gap-2 px-2.5 py-1.5"
              :class="index > 0 ? 'shadow-[inset_0_1px_0_var(--ui-divider)]' : ''"
            >
              <BaseCheckbox
                bare
                :model-value="node.enabled"
                @update:model-value="updateNode(node, Boolean($event))"
              >
                <span class="sr-only">启用 {{ node.name }}</span>
              </BaseCheckbox>
              <div class="min-w-0 flex-1 truncate text-sm text-foreground" :title="node.name">
                {{ node.name }}
              </div>
              <span
                class="w-14 shrink-0 text-right font-mono text-xs tabular-nums text-foreground-muted"
                :class="props.nodeDelays[node.name] === null ? 'text-danger' : ''"
              >
                {{ delayLabel(node.name) }}
              </span>
              <BaseButton
                size="sm"
                variant="ghost"
                icon-only
                class="shrink-0"
                :loading="props.testingNodeNames.includes(node.name)"
                :disabled="props.testingAllNodes"
                :aria-label="`测试 ${node.name}`"
                title="测试节点"
                @click="emit('testNode', node.name)"
              >
                <AppIcon name="icon-[mdi--speedometer]" :size="15" aria-hidden="true" />
              </BaseButton>
              <BaseButton
                size="sm"
                variant="ghost"
                icon-only
                class="shrink-0 text-danger"
                :aria-label="`删除 ${node.name}`"
                title="删除节点"
                @click="removeNode(node)"
              >
                <AppIcon name="icon-[mdi--trash-can-outline]" :size="15" aria-hidden="true" />
              </BaseButton>
            </div>
          </BaseScrollbar>
        </div>
        <AppEmptyState
          v-else
          compact
          icon="icon-[mdi--lan-disconnect]"
          title="暂无节点"
          description="先拉取策略组，再读取其中的可用节点。"
          class="flex-1 rounded-(--ui-radius-sm) shadow-ui-inset"
        />
      </AppSubsection>
    </div>
  </AppSection>
</template>
