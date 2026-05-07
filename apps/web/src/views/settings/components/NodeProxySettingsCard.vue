<script setup lang="ts">
import { computed } from "vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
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

</script>

<template>
  <BaseCard class="flex w-full break-inside-avoid flex-col gap-4 xl:h-full xl:min-h-0 xl:overflow-hidden" padding="md">
    <section class="flex min-h-0 flex-1 flex-col gap-4 xl:overflow-hidden">
      <div class="flex shrink-0 flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
            <span class="h-2 w-2 rounded-full bg-(--ui-info)"></span>
            <span>节点代理</span>
          </div>
          <div class="text-xs text-(--ui-text-muted)">
            连接本机 Clash Verge/Mihomo 控制接口；每轮任务开始前只从已勾选节点中随机切换。
          </div>
        </div>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存节点代理
        </BaseButton>
      </div>

      <div class="grid min-h-0 flex-1 gap-4 overflow-hidden border-t border-(--ui-border) pt-4 xl:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
        <div class="flex min-h-0 min-w-0 flex-col gap-4 overflow-hidden xl:border-r xl:border-(--ui-border) xl:pr-4">
          <div class="shrink-0">
            <BaseCheckbox
              :model-value="props.modelValue.enabled"
              label="启用节点代理"
              @update:model-value="updateField('enabled', Boolean($event))"
            />
          </div>

          <div class="grid min-h-0 flex-1 grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-3 overflow-hidden">
            <div class="min-w-0">
              <label class="text-xs text-(--ui-text-muted)">本机控制接口</label>
              <div class="mt-2">
                <BaseInput
                  :model-value="props.modelValue.controllerUrl"
                  placeholder="http://127.0.0.1:9090"
                  size="sm"
                  @update:model-value="updateField('controllerUrl', String($event))"
                />
              </div>
            </div>
            <div class="min-w-0">
              <label class="text-xs text-(--ui-text-muted)">代理选择器</label>
              <div class="mt-2 flex gap-2">
                <BaseSelect
                  :model-value="props.modelValue.selector"
                  class="min-w-0 flex-1"
                  :options="selectorOptions"
                  placeholder="GLOBAL"
                  searchable
                  search-placeholder="搜索策略组..."
                  size="sm"
                  @update:model-value="updateSelector(String($event))"
                />
                <BaseButton size="sm" variant="outline" :loading="props.loadingSelectors" @click="emit('loadSelectors')">
                  拉取
                </BaseButton>
              </div>
            </div>
            <div class="flex min-h-0 min-w-0 flex-col overflow-hidden">
              <label class="text-xs text-(--ui-text-muted)">同步应用到</label>
              <div class="mt-2 min-h-0 flex-1 overscroll-contain overflow-y-auto overflow-x-hidden pr-1">
                <div class="grid gap-2">
                <BaseCheckbox
                  v-for="selector in props.selectors"
                  :key="selector.name"
                  :model-value="props.modelValue.selectors.includes(selector.name)"
                  class="w-full max-w-full min-w-0"
                  @update:model-value="updateTargetSelector(selector.name, Boolean($event))"
                >
                  <span class="block min-w-0 break-all text-xs leading-snug">
                    {{ selector.now ? `${selector.name} -> ${selector.now}` : selector.name }}
                  </span>
                </BaseCheckbox>
                </div>
              </div>
            </div>
            <div class="min-w-0">
              <label class="text-xs text-(--ui-text-muted)">Secret</label>
              <div class="mt-2">
                <BaseInput
                  :model-value="props.modelValue.secret"
                  type="password"
                  placeholder="Clash external-controller secret"
                  size="sm"
                  @update:model-value="updateField('secret', String($event))"
                />
              </div>
            </div>
          </div>
        </div>

        <div class="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden">
          <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div>
              <div class="text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">节点列表</div>
              <div class="mt-1 text-xs text-(--ui-text-muted)">已启用 {{ enabledNodesCount }} / {{ props.modelValue.nodes.length }}</div>
            </div>
            <div class="flex shrink-0 flex-wrap justify-end gap-2">
              <BaseButton
                size="sm"
                variant="outline"
                :disabled="enabledNodesCount === 0"
                @click="clearCheckedNodes"
              >
                一键清除勾选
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
            </div>
          </div>

          <div v-if="props.modelValue.nodes.length" class="min-h-0 overflow-hidden">
            <div class="h-full min-h-0 overscroll-contain space-y-2 overflow-y-auto overflow-x-hidden pb-3 pr-1">
              <div
                v-for="node in props.modelValue.nodes"
                :key="node.name"
                class="grid w-full min-w-0 gap-3 rounded-(--ui-radius-sm) border border-(--ui-border) bg-(--ui-surface-muted) px-3 py-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
              >
                <BaseCheckbox
                  :model-value="node.enabled"
                  class="w-full max-w-full min-w-0"
                  @update:model-value="updateNode(node, Boolean($event))"
                >
                  <span class="block min-w-0 break-all leading-snug">{{ node.name }}</span>
                </BaseCheckbox>
                <div class="flex min-w-0 flex-wrap items-center gap-2 md:flex-nowrap md:justify-end">
                  <span class="min-w-12 text-right text-xs text-(--ui-text-muted)">
                    {{ props.nodeDelays[node.name] === undefined ? "" : props.nodeDelays[node.name] === null ? "失败" : `${props.nodeDelays[node.name]}ms` }}
                  </span>
                  <BaseButton
                    size="sm"
                    variant="outline"
                    :loading="props.testingNodeNames.includes(node.name)"
                    :disabled="props.testingAllNodes"
                    @click="emit('testNode', node.name)"
                  >
                    测试
                  </BaseButton>
                  <BaseButton size="sm" variant="ghost" @click="removeNode(node)">移除</BaseButton>
                </div>
              </div>
            </div>
          </div>
          <div v-else class="rounded-(--ui-radius-sm) border border-(--ui-border) bg-(--ui-surface-muted) px-3 py-4 text-xs text-(--ui-text-muted)">
            暂无节点，先从控制接口拉取或手动添加。
          </div>
        </div>
      </div>
    </section>

  </BaseCard>
</template>
