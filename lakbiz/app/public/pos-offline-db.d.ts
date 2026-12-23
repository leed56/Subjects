import type { FinalizeSaleWithTendersInput } from '../src/lib/supabase/sale-tender-client';
export type PosProduct = { id: string; name: string; nameSi?: string; nameTa?: string; sku?: string; barcode?: string; category?: string; unit?: string; mrp?: number; sellPrice: number; stockQty: number };
export type PosSnapshot = { orgId: string; userId: string; shopName: string; shopAddress?: string; shopPhone?: string; expiresAt: number; products: PosProduct[] };
export type PosSale = { id: string; orgId: string; userId: string; createdAt: string; payload: FinalizeSaleWithTendersInput; status: 'pending' | 'blocked' | 'synced'; error?: string; billNo?: string };
export function readSnapshot(): Promise<PosSnapshot | undefined>;
export function readSnapshotRevision(): Promise<number>;
export function saveSnapshot(snapshot: PosSnapshot, expectedRevision?: number): Promise<boolean>;
export function clearSnapshot(): Promise<void>;
export function listSales(orgId: string, userId: string): Promise<PosSale[]>;
export function enqueueSale(entry: Omit<PosSale, 'status'>, now?: number): Promise<PosSale>;
export function acknowledgeSale(id: string, billNo: string): Promise<boolean>;
export function blockSale(id: string, error: string): Promise<void>;
export function retrySale(id: string): Promise<void>;

export function clearSnapshotForOtherUser(userId: string): Promise<void>;

export function countPendingSales(orgId: string): Promise<number>;
