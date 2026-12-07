import * as vscode from 'vscode';
import type { GameDataInfo, GameDataType, GameMoveSummary, GameSearchPayload } from '../../shared/messages';

interface IndexedMonster {
    id: number;
    name: string;
    lower: string;
    moves: GameMoveSummary[];
}

interface IndexedMintmark {
    id: number;
    name: string;
    lower: string;
    effect: string;
    series: { id: number; name: string } | null;
}

interface IndexedNature {
    id: number;
    name: string;
    lower: string;
    effect: string;
    detail: string;
    boost: string;
    weaken: string;
}

interface IndexedFeature {
    /** 特性行号，全局唯一 */
    id: number;
    /** 效果类型ID，多个特性可能共用 */
    eid: number;
    name: string;
    lower: string;
    effect: string;
    star: number;
}

interface GameDataIndex {
    monsters: IndexedMonster[];
    mintmarks: IndexedMintmark[];
    natures: IndexedNature[];
    features: IndexedFeature[];
}

/** 从官方 Unity 数据转换而来的紧凑快照；更新快照存放于 globalStorage，内置种子随扩展发布。 */
export interface GameDataSnapshot {
    version: 1;
    source: string;
    updatedAt: string;
    skills: Record<string, string>;
    classes: Record<string, string>;
    monsters: [number, string, number[]][];
    mintmarks: [number, string, string, number | null][];
    /** [性格ID, 名称, 效果, 数值说明, 提升属性, 降低属性] */
    natures?: ([number, string, string, string] | [number, string, string, string, string, string])[];
    /** [特性行号, 效果ID, 名称, 效果, 星级] */
    features?: ([number, string, string, number] | [number, number, string, string, number])[];
    /** 仅内置 seed 使用：记录生成时的 ETag，首次检查时可直接判定为最新。 */
    check?: { host: string; etags: Record<string, string> };
}

const RESULT_LIMIT = 50;

/** 旧快照可能包含 Type 4 碎片（小/中/大碎片），加载时排除。 */
const DEPRECATED_MINTMARK_IDS = new Set([50001, 50002, 50003]);

let indexPromise: Promise<GameDataIndex> | undefined;
let currentSource: GameDataInfo['source'] = 'bundled';
let currentUpdatedAt: string | undefined;

export function loadGameData(context: vscode.ExtensionContext): Promise<GameDataIndex> {
    indexPromise ??= loadIndex(context).catch((error: unknown) => {
        indexPromise = undefined;
        throw error;
    });
    return indexPromise;
}

export async function getGameDataInfo(context: vscode.ExtensionContext): Promise<GameDataInfo> {
    const index = await loadGameData(context);
    return {
        source: currentSource,
        updatedAt: currentUpdatedAt,
        monsters: index.monsters.length,
        mintmarks: index.mintmarks.length,
    };
}

/** 更新快照后调用，让下一次搜索重新加载。 */
export function invalidateGameDataCache(): void {
    indexPromise = undefined;
    currentSource = 'bundled';
    currentUpdatedAt = undefined;
}

export function snapshotUri(context: vscode.ExtensionContext): vscode.Uri {
    return vscode.Uri.joinPath(context.globalStorageUri, 'game-data', 'snapshot.json');
}

export async function getSeedCheckState(
    context: vscode.ExtensionContext
): Promise<{ host: string; etags: Record<string, string> } | undefined> {
    const seed = await readSnapshotFile(seedUri(context), '读取内置数据失败');
    return seed?.check;
}

function seedUri(context: vscode.ExtensionContext): vscode.Uri {
    return vscode.Uri.joinPath(context.extensionUri, 'resources', 'game-data', 'seed.json');
}

async function loadIndex(context: vscode.ExtensionContext): Promise<GameDataIndex> {
    const snapshot = await readSnapshotFile(snapshotUri(context), '读取更新快照失败，改用内置数据');
    const seed = await readSnapshotFile(seedUri(context), '读取内置数据失败');

    // 扩展升级后内置数据可能比上次下载的快照新，此时应以内置数据为准。
    const useSeed = seed !== undefined && (snapshot === undefined || newerThan(seed, snapshot));
    const chosen = useSeed ? seed : snapshot;

    if (!chosen) {
        currentSource = 'bundled';
        currentUpdatedAt = undefined;
        throw new Error('缺少内置游戏数据（seed.json）');
    }

    currentSource = useSeed ? 'bundled' : 'snapshot';
    currentUpdatedAt = chosen.updatedAt;
    return snapshotToIndex(chosen);
}

/** 按 updatedAt 判断新旧；时间无法解析的一方视为更旧。 */
function newerThan(candidate: GameDataSnapshot, base: GameDataSnapshot): boolean {
    const at = Date.parse(candidate.updatedAt);
    const bt = Date.parse(base.updatedAt);
    if (Number.isNaN(at)) {
        return false;
    }
    return Number.isNaN(bt) || at > bt;
}

export async function searchGameData(
    context: vscode.ExtensionContext,
    kind: GameDataType,
    query: string
): Promise<GameSearchPayload> {
    const index = await loadGameData(context);
    const text = query.trim();
    const empty: GameSearchPayload = { total: 0, monsters: [], mintmarks: [], natures: [], features: [] };
    // 性格和特性数量少，空搜索时直接列出全部，方便按效果浏览。
    const browsesAll = kind === 'nature' || kind === 'feature';
    if (!text && !browsesAll) {
        return empty;
    }

    const numeric = /^\d+$/.test(text) ? Number(text) : undefined;
    const lower = text.toLowerCase();

    if (kind === 'nature') {
        const matched = index.natures.filter((item) =>
            numeric === undefined
                ? item.lower.includes(lower) ||
                  item.effect.toLowerCase().includes(lower) ||
                  item.detail.toLowerCase().includes(lower)
                : item.id === numeric
        );
        return {
            ...empty,
            total: matched.length,
            natures: matched.map((item) => ({
                id: item.id,
                name: item.name,
                effect: item.effect,
                detail: item.detail,
                boost: item.boost,
                lower: item.weaken,
            })),
        };
    }

    if (kind === 'feature') {
        const matched = index.features
            .filter((item) =>
                numeric === undefined
                    ? item.lower.includes(lower) || item.effect.toLowerCase().includes(lower)
                    : item.id === numeric || item.eid === numeric
            )
            .sort((a, b) => a.name.localeCompare(b.name, 'zh') || a.star - b.star);
        return {
            ...empty,
            total: matched.length,
            features: matched.map((item) => ({
                id: item.id,
                eid: item.eid,
                name: item.name,
                effect: item.effect,
                star: item.star,
            })),
        };
    }

    if (kind === 'mintmark') {
        const matched = index.mintmarks.filter((item) =>
            numeric === undefined ? item.lower.includes(lower) : item.id === numeric
        );
        return {
            ...empty,
            total: matched.length,
            mintmarks: matched.slice(0, RESULT_LIMIT).map((item) => ({
                id: item.id,
                name: item.name,
                effect: item.effect,
                series: item.series,
            })),
        };
    }

    const matched = index.monsters.filter((item) =>
        numeric === undefined ? item.lower.includes(lower) : item.id === numeric
    );
    return {
        ...empty,
        total: matched.length,
        monsters: matched.slice(0, RESULT_LIMIT).map((item) => ({ id: item.id, name: item.name, moves: item.moves })),
    };
}

async function readSnapshotFile(uri: vscode.Uri, errorLabel: string): Promise<GameDataSnapshot | undefined> {
    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const data = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        if (!isValidSnapshot(data)) {
            console.warn(`[数据查询] ${errorLabel}：快照格式无效`);
            return undefined;
        }
        return data;
    } catch (error) {
        const code = (error as { code?: string }).code;
        if (code !== 'FileNotFound') {
            console.error(`[数据查询] ${errorLabel}`, error);
        }
        return undefined;
    }
}

function isValidSnapshot(value: unknown): value is GameDataSnapshot {
    if (!value || typeof value !== 'object') {
        return false;
    }
    const snapshot = value as Partial<GameDataSnapshot>;
    if (
        snapshot.version !== 1 ||
        typeof snapshot.updatedAt !== 'string' ||
        !snapshot.skills ||
        !snapshot.classes ||
        !Array.isArray(snapshot.monsters) ||
        !Array.isArray(snapshot.mintmarks)
    ) {
        return false;
    }

    if (
        snapshot.check &&
        (typeof snapshot.check.host !== 'string' || !snapshot.check.etags || typeof snapshot.check.etags !== 'object')
    ) {
        return false;
    }

    return (
        snapshot.monsters.every(
            (item) =>
                Array.isArray(item) &&
                item.length === 3 &&
                typeof item[0] === 'number' &&
                typeof item[1] === 'string' &&
                Array.isArray(item[2])
        ) &&
        snapshot.mintmarks.every(
            (item) =>
                Array.isArray(item) &&
                item.length === 4 &&
                typeof item[0] === 'number' &&
                typeof item[1] === 'string' &&
                typeof item[2] === 'string' &&
                (item[3] === null || typeof item[3] === 'number')
        ) &&
        (snapshot.natures ?? []).every(
            (item) =>
                Array.isArray(item) &&
                (item.length === 4 || item.length === 6) &&
                typeof item[0] === 'number' &&
                typeof item[1] === 'string' &&
                typeof item[2] === 'string' &&
                typeof item[3] === 'string'
        ) &&
        (snapshot.features ?? []).every(
            (item) =>
                Array.isArray(item) &&
                (item.length === 4 || item.length === 5) &&
                typeof item[0] === 'number' &&
                (item.length === 5
                    ? typeof item[1] === 'number' &&
                      typeof item[2] === 'string' &&
                      typeof item[3] === 'string' &&
                      typeof item[4] === 'number'
                    : typeof item[1] === 'string' && typeof item[2] === 'string' && typeof item[3] === 'number')
        )
    );
}

function snapshotToIndex(snapshot: GameDataSnapshot): GameDataIndex {
    return {
        monsters: snapshot.monsters.map(([id, name, moveIds]) => ({
            id,
            name,
            lower: name.toLowerCase(),
            moves: moveIds.map((skillId) => ({ id: skillId, name: snapshot.skills[String(skillId)] ?? '未知技能' })),
        })),
        mintmarks: snapshot.mintmarks
            .filter(([id]) => !DEPRECATED_MINTMARK_IDS.has(id))
            .map(([id, name, effect, classId]) => ({
                id,
                name,
                lower: name.toLowerCase(),
                effect,
                series:
                    classId === null ? null : { id: classId, name: snapshot.classes[String(classId)] ?? '未知系列' },
            })),
        natures: (snapshot.natures ?? []).map(([id, name, effect, detail, boost, weaken]) => ({
            id,
            name,
            lower: name.toLowerCase(),
            effect,
            detail,
            boost: boost ?? '',
            weaken: weaken ?? '',
        })),
        features: (snapshot.features ?? []).map((item) =>
            item.length === 5
                ? {
                      id: item[0],
                      eid: item[1],
                      name: item[2],
                      lower: item[2].toLowerCase(),
                      effect: item[3],
                      star: item[4],
                  }
                : {
                      // 旧快照只有效果ID，行号退回效果ID
                      id: item[0],
                      eid: item[0],
                      name: item[1],
                      lower: item[1].toLowerCase(),
                      effect: item[2],
                      star: item[3],
                  }
        ),
    };
}
