/** 扩展与 webview 之间的消息协议，两端共用。 */
export interface MagicManageData {
    portLimit: string;
    versionMajor: string;
    versionMinor: string;
    apiParam: string;
    versionCheck1: string;
    versionCheck2: string;
    blacklist: string;
    appid: string;
    sponsorDays: string;
}

export interface CompletionStat {
    key: string;
    count: number;
}

export type ImportFileKind = 'custom-attack' | 'custom-magic';

export type GameDataType = 'monster' | 'mintmark' | 'nature' | 'feature';

export interface GameMoveSummary {
    id: number;
    name: string;
}

export interface GameMonsterSummary {
    id: number;
    name: string;
    moves: GameMoveSummary[];
}

export interface GameMintmarkSummary {
    id: number;
    name: string;
    effect: string;
    series: { id: number; name: string } | null;
}

export interface GameNatureSummary {
    id: number;
    name: string;
    effect: string;
    detail: string;
    /** 提升的属性名，平衡性格为空 */
    boost: string;
    /** 降低的属性名，平衡性格为空 */
    lower: string;
}

export interface GameFeatureSummary {
    /** 特性行号，全局唯一 */
    id: number;
    /** 效果ID，多个特性可能共用 */
    eid: number;
    name: string;
    effect: string;
    star: number;
}

export interface GameSearchPayload {
    total: number;
    monsters: GameMonsterSummary[];
    mintmarks: GameMintmarkSummary[];
    natures: GameNatureSummary[];
    features: GameFeatureSummary[];
}

export type GameDataInfoSource = 'bundled' | 'snapshot';

export interface GameDataInfo {
    source: GameDataInfoSource;
    updatedAt?: string;
    monsters: number;
    mintmarks: number;
}

export type GameDataUpdateState = 'checking' | 'downloading' | 'latest' | 'updated' | 'error';

export const DEFAULT_MAGIC_MANAGE: MagicManageData = {
    portLimit: '0',
    versionMajor: '0',
    versionMinor: '1',
    apiParam: '',
    versionCheck1: '1',
    versionCheck2: '0',
    blacklist: '',
    appid: '',
    sponsorDays: '1',
};

export type WebviewMessage =
    | { command: 'show-warning'; message: string }
    | { command: '精灵培养'; content: string }
    | { command: 'add-packet'; content: string }
    | { command: 'add-delay'; content: string }
    | { command: 'add-battle-delay'; content: string }
    | { command: '精灵首发'; content: string }
    | { command: '精灵切换-ID'; content: string }
    | { command: '精灵切换-位置'; content: string }
    | { command: '设置背包'; content: string }
    | { command: '接管对战'; content: string }
    | { command: '使用技能'; content: string }
    | { command: '使用道具'; content: string }
    | { command: '战前准备'; content: string }
    | { command: 'attack-loop-head' }
    | { command: 'attack-loop-tail' }
    | { command: 'battle-loop-head'; content: string }
    | { command: 'battle-loop-tail'; content: string }
    | { command: 'if-loop-head'; content: string }
    | { command: 'if-loop-tail' }
    | { command: 'if-loop-break' }
    | {
          command: 'if-loop-condition';
          relation: '判断真' | '且' | '或' | '判断假';
          level: number;
          condition: string;
      }
    | { command: 'count-loop-head'; loopId: string; value: string; init: string }
    | { command: 'count-loop-tail'; loopId: string }
    | { command: 'wild-pokemon'; type: string; mapId: string; pokemonId: string }
    | { command: 'output'; content: string }
    | { command: 'custom-attack-add'; battlePacket: string; fileName: string; filePath: string }
    | { command: 'custom-attack-var-add'; varName: string; filePath: string }
    | { command: 'custom-attack-use-var'; battlePacket: string; varName: string }
    | {
          command: 'custom-attack-settings';
          disableTeam: string;
          disablePreBattle: string;
          disableAttack: string;
          shieldCts: string;
      }
    | {
          command: 'custom-magic-add';
          passCurrent: string;
          returnVar: string;
          password: string;
          fileName: string;
          filePath: string;
      }
    | {
          command: 'custom-magic-plain-add';
          passCurrent: string;
          returnVar: string;
          varName: string;
          plainContent: string;
      }
    | { command: 'custom-magic-plain-decode'; plainContent: string }
    | { command: 'custom-magic-var-add'; varName: string; filePath: string }
    | {
          command: 'custom-magic-use-var';
          passCurrent: string;
          returnVar: string;
          password: string;
          varName: string;
      }
    | { command: 'variable-clear' }
    | {
          command: 'variable-add';
          varName: string;
          varType: string;
          varValue: string;
          customValue: string;
          attrType: string;
          attrValue: string;
      }
    | {
          command: 'magic-manage';
          portLimit: string;
          versionMajor: string;
          versionMinor: string;
          apiParam: string;
          versionCheck1: string;
          versionCheck2: string;
          blacklist: string;
          appid: string;
          sponsorDays: string;
      }
    | { command: 'load-magic-manage' }
    | { command: 'pick-file'; kind: ImportFileKind }
    | { command: 'search-game-data'; kind: GameDataType; query: string }
    | { command: 'load-game-data-info' }
    | { command: 'check-game-data'; force: boolean }
    | { command: 'load' }
    | { command: 'reset' };

export type ExtensionMessage =
    | { command: 'magic-manage-loaded'; data: MagicManageData }
    | { command: 'refresh'; stats: CompletionStat[]; total: number }
    | { command: 'file-picked'; kind: ImportFileKind; fileName: string; filePath: string }
    | { command: 'custom-magic-plain-decoded'; text: string }
    | ({ command: 'game-data-result'; kind: GameDataType; query: string } & GameSearchPayload)
    | { command: 'game-data-error'; message: string }
    | ({ command: 'game-data-info' } & GameDataInfo)
    | ({ command: 'game-data-updated' } & GameDataInfo)
    | { command: 'game-data-status'; state: GameDataUpdateState; message?: string }
    | { command: 'reset-form' };
