<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type {
    GameDataInfo,
    GameDataType,
    GameFeatureSummary,
    GameMintmarkSummary,
    GameMonsterSummary,
    GameNatureSummary,
} from '../../shared/messages';
import { onMessage, post, usePersistedRefs, warn } from '../vscode-api';
import FieldGroup from '../components/FieldGroup.vue';

const KINDS: { value: GameDataType; label: string; search: string; placeholder: string }[] = [
    { value: 'monster', label: '精灵', search: '精灵搜索', placeholder: '输入精灵名称或精灵ID' },
    { value: 'mintmark', label: '刻印', search: '刻印搜索', placeholder: '输入刻印名称或刻印ID' },
    { value: 'nature', label: '性格', search: '性格搜索', placeholder: '输入名称、ID或效果关键词' },
    { value: 'feature', label: '特性', search: '特性搜索', placeholder: '输入名称、ID或效果关键词' },
];

const NATURE_STATS = ['攻击', '防御', '特攻', '特防', '速度'];
const NATURE_FILTERS = [
    { value: 'balance', label: '平衡发展' },
    ...NATURE_STATS.map((stat) => ({ value: `boost:${stat}`, label: `提升${stat}` })),
    ...NATURE_STATS.map((stat) => ({ value: `lower:${stat}`, label: `降低${stat}` })),
];

const kind = ref<GameDataType>('monster');
const monsterQuery = ref('');
const mintmarkQuery = ref('');
const natureQuery = ref('');
const featureQuery = ref('');
const natureFilter = ref('');
const total = ref(0);
const monsters = ref<GameMonsterSummary[]>([]);
const mintmarks = ref<GameMintmarkSummary[]>([]);
const natures = ref<GameNatureSummary[]>([]);
const features = ref<GameFeatureSummary[]>([]);
const loading = ref(false);
const error = ref('');
const searched = ref(false);
const info = ref<GameDataInfo | null>(null);
const updateState = ref<'idle' | 'checking' | 'downloading'>('idle');
const listEl = ref<HTMLElement | null>(null);

usePersistedRefs({
    kind,
    monsterQuery,
    mintmarkQuery,
    natureQuery,
    featureQuery,
    natureFilter,
});

/** 四种查询各自保留输入内容，切换时只切换到该查询自己的数据。 */
const QUERIES = {
    monster: monsterQuery,
    mintmark: mintmarkQuery,
    nature: natureQuery,
    feature: featureQuery,
} as const;

const query = computed({
    get: () => QUERIES[kind.value].value,
    set: (value: string) => {
        QUERIES[kind.value].value = value;
    },
});

const current = computed(() => KINDS.find((item) => item.value === kind.value) ?? KINDS[0]);
const searchLabel = computed(() => current.value.search);
const placeholder = computed(() => current.value.placeholder);
const visibleMonsters = computed(() => (kind.value === 'monster' ? monsters.value : []));
const visibleMintmarks = computed(() => (kind.value === 'mintmark' ? mintmarks.value : []));
const visibleNatures = computed(() => {
    if (kind.value !== 'nature') {
        return [];
    }
    const filter = natureFilter.value;
    if (!filter) {
        return natures.value;
    }
    if (filter === 'balance') {
        return natures.value.filter((item) => !item.boost && !item.lower);
    }
    const [direction, stat] = filter.split(':');
    return natures.value.filter((item) =>
        direction === 'lower' ? item.lower === stat : item.boost === stat
    );
});
/** 同名特性按 EID 拆开显示（有的特性 0 星和升星后是不同的效果 ID），一个 EID 一张卡片。 */
const visibleFeatures = computed(() => {
    if (kind.value !== 'feature') {
        return [];
    }
    const groups = new Map<string, { id: number; eid: number; name: string; items: GameFeatureSummary[] }>();
    for (const item of features.value) {
        const key = `${item.name}-${item.eid}`;
        const group = groups.get(key);
        if (group) {
            group.items.push(item);
        } else {
            groups.set(key, { id: item.id, eid: item.eid, name: item.name, items: [item] });
        }
    }
    return [...groups.values()];
});
const shown = computed(
    () =>
        visibleMonsters.value.length +
        visibleMintmarks.value.length +
        visibleNatures.value.length +
        visibleFeatures.value.length
);
const browsesAll = computed(() => kind.value === 'nature' || kind.value === 'feature');
const truncated = computed(() => !browsesAll.value && total.value > shown.value);
const busy = computed(() => updateState.value === 'checking' || updateState.value === 'downloading');

const STATUS_TIMEOUT = 150_000;
let statusTimer: ReturnType<typeof setTimeout> | undefined;

const statusText = computed(() => {
    if (updateState.value === 'checking') {
        return '检查更新中…';
    }
    if (updateState.value === 'downloading') {
        return '更新数据中…';
    }
    if (!info.value) {
        return '数据加载中…';
    }
    if (info.value.source === 'snapshot' && info.value.updatedAt) {
        return `更新于 ${formatDate(info.value.updatedAt)}`;
    }
    return '内置数据';
});

function clearStatusTimer(): void {
    window.clearTimeout(statusTimer);
    statusTimer = undefined;
}

function armStatusTimer(): void {
    clearStatusTimer();
    statusTimer = setTimeout(() => {
        if (updateState.value === 'checking' || updateState.value === 'downloading') {
            updateState.value = 'idle';
            warn('更新超时，继续使用当前数据');
        }
    }, STATUS_TIMEOUT);
}

function formatDate(value?: string): string {
    if (!value) {
        return '';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    const pad = (number: number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function updateData(): void {
    if (busy.value) {
        return;
    }
    updateState.value = 'checking';
    armStatusTimer();
    post({ command: 'check-game-data', force: true });
}

let timer: ReturnType<typeof setTimeout> | undefined;

function clearResults(): void {
    total.value = 0;
    monsters.value = [];
    mintmarks.value = [];
    natures.value = [];
    features.value = [];
    error.value = '';
    loading.value = false;
    searched.value = false;
}

function search(): void {
    window.clearTimeout(timer);
    error.value = '';
    const text = query.value.trim();
    if (!text && !browsesAll.value) {
        clearResults();
        return;
    }
    loading.value = true;
    post({ command: 'search-game-data', kind: kind.value, query: text });
}

function scheduleSearch(): void {
    window.clearTimeout(timer);
    timer = setTimeout(search, 200);
}

watch(kind, () => {
    window.clearTimeout(timer);
    clearResults();
    if (query.value.trim() || browsesAll.value) {
        search();
    }
});

watch(monsterQuery, () => {
    if (kind.value === 'monster') {
        scheduleSearch();
    }
});

watch(mintmarkQuery, () => {
    if (kind.value === 'mintmark') {
        scheduleSearch();
    }
});

watch(natureQuery, () => {
    if (kind.value === 'nature') {
        scheduleSearch();
    }
});

watch(featureQuery, () => {
    if (kind.value === 'feature') {
        scheduleSearch();
    }
});

watch(natureFilter, () => {
    // 列表是独立滚动区，换筛选条件时回到顶部，避免留在上一个条件的底部。
    if (listEl.value) {
        listEl.value.scrollTop = 0;
    }
});

onMounted(() => {
    post({ command: 'load-game-data-info' });
    post({ command: 'check-game-data', force: false });
    if (query.value.trim() || browsesAll.value) {
        search();
    }
});

onMessage((message) => {
    if (message.command === 'game-data-info') {
        info.value = {
            source: message.source,
            updatedAt: message.updatedAt,
            monsters: message.monsters,
            mintmarks: message.mintmarks,
        };
        return;
    }

    if (message.command === 'game-data-updated') {
        info.value = {
            source: message.source,
            updatedAt: message.updatedAt,
            monsters: message.monsters,
            mintmarks: message.mintmarks,
        };
        updateState.value = 'idle';
        clearStatusTimer();
        if (query.value.trim()) {
            search();
        }
        return;
    }

    if (message.command === 'game-data-status') {
        if (message.state === 'checking' || message.state === 'downloading') {
            updateState.value = message.state;
            armStatusTimer();
        } else {
            updateState.value = 'idle';
            clearStatusTimer();
        }
        return;
    }

    if (message.command === 'game-data-error') {
        error.value = message.message;
        loading.value = false;
        searched.value = true;
        return;
    }

    if (message.command !== 'game-data-result') {
        return;
    }

    if (message.kind !== kind.value || message.query !== query.value.trim()) {
        return;
    }

    total.value = message.total;
    monsters.value = message.monsters;
    mintmarks.value = message.mintmarks;
    natures.value = message.natures;
    features.value = message.features;
    loading.value = false;
    searched.value = true;
});
</script>

<template>
    <div class="container game-data-view">
        <div class="game-data-status">
            <span class="game-data-status-text">{{ statusText }}</span>
            <button class="btn-small" :disabled="busy" @click="updateData">检查更新</button>
        </div>
        <FieldGroup label="数据类型">
            <div class="inline">
                <label v-for="item in KINDS" :key="item.value" class="choice">
                    <input v-model="kind" type="radio" :value="item.value" />
                    <span>{{ item.label }}</span>
                </label>
            </div>
        </FieldGroup>
        <FieldGroup :label="searchLabel">
            <div class="input-row">
                <input v-model="query" type="text" :placeholder="placeholder" @keyup.enter="search" />
                <button @click="search">搜索</button>
            </div>
            <div v-if="kind === 'nature'" class="cell">
                <span class="label">属性:</span>
                <select v-model="natureFilter">
                    <option value="">不限</option>
                    <option v-for="option in NATURE_FILTERS" :key="option.value" :value="option.value">
                        {{ option.label }}
                    </option>
                </select>
            </div>
        </FieldGroup>
        <div v-if="error" class="game-data-tip error">加载失败：{{ error }}</div>
        <div v-else-if="loading" class="game-data-tip">搜索中…</div>
        <div v-else-if="searched && shown === 0" class="game-data-tip">无匹配结果</div>
        <template v-else-if="searched">
            <div v-if="truncated" class="game-data-tip">
                共 {{ total }} 条，仅显示前 {{ shown }} 条，请输入更精确的名称或ID
            </div>
            <div ref="listEl" class="game-data-list">
                <div v-for="monster in visibleMonsters" :key="`monster-${monster.id}`" class="game-data-card">
                    <div class="game-data-head">
                        <span class="game-data-name">{{ monster.name }}</span>
                        <span class="item-id">ID {{ monster.id }}</span>
                    </div>
                    <div class="game-data-sub">可用技能 {{ monster.moves.length }} 个</div>
                    <div v-if="monster.moves.length" class="game-data-moves">
                        <span
                            v-for="move in monster.moves"
                            :key="move.id"
                            class="game-data-move"
                            :title="`技能ID ${move.id}`"
                        >
                            {{ move.name }}<span class="item-id">{{ move.id }}</span>
                        </span>
                    </div>
                    <div v-else class="game-data-sub">无技能数据</div>
                </div>
                <div v-for="mintmark in visibleMintmarks" :key="`mintmark-${mintmark.id}`" class="game-data-card">
                    <div class="game-data-head">
                        <span class="game-data-name">{{ mintmark.name }}</span>
                        <span class="item-id">ID {{ mintmark.id }}</span>
                    </div>
                    <div class="game-data-sub">
                        <template v-if="mintmark.series">
                            所属系列：{{ mintmark.series.name }}（ID {{ mintmark.series.id }}）
                        </template>
                        <template v-else>所属系列：无</template>
                    </div>
                    <div v-if="mintmark.effect" class="game-data-sub">效果：{{ mintmark.effect }}</div>
                </div>
                <div v-for="nature in visibleNatures" :key="`nature-${nature.id}`" class="game-data-card">
                    <div class="game-data-head">
                        <span class="game-data-name">{{ nature.name }}</span>
                        <span class="item-id">ID {{ nature.id }}</span>
                    </div>
                    <div v-if="nature.effect" class="game-data-sub">效果：{{ nature.effect }}</div>
                    <div v-if="nature.detail" class="game-data-sub">{{ nature.detail }}</div>
                </div>
                <div
                    v-for="group in visibleFeatures"
                    :key="`feature-${group.name}-${group.eid}`"
                    class="game-data-card"
                >
                    <div class="game-data-head">
                        <span class="game-data-name">{{ group.name }}</span>
                        <span class="item-id">ID {{ group.id }} · EID {{ group.eid }}</span>
                    </div>
                    <div v-for="item in group.items" :key="item.id" class="game-data-sub">
                        {{ item.star }} 星<template v-if="item.effect">：{{ item.effect }}</template>
                    </div>
                </div>
            </div>
        </template>
    </div>
</template>
