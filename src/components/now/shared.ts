// Общее для блоков «что сейчас»
import type { QuestTask } from '../../questdata';

export type MapRow = { name: string; tasks: number };
export type CurTask = QuestTask & { maps?: string[] };
