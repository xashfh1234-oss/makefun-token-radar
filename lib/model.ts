// Snapshot-only peer valuation. Live tokens establish comparables; only pre-token records are ranked.
export interface SnapshotProtocol { slug:string; name:string; category:string|null; chains:string[]; tvl_usd:number; change_7d:number|null; mcap_usd:number|null; listed_at:string|null; gecko_id:string|null; symbol:string|null }
export interface Snapshot { as_of:string; source:string; floor_usd:number; protocols:SnapshotProtocol[]; watchlist:string[] }
export interface ModelConstants { multiple_floor:number; multiple_cap:number; growth_floor:number; growth_cap:number; growth_weight:number; maturity_floor:number; maturity_range:number; maturity_days:number; unknown_age_days:number; chain_step:number; chain_cap:number }
export const MODEL:ModelConstants = {multiple_floor:0.25,multiple_cap:4.5,growth_floor:-60,growth_cap:120,growth_weight:0.5,maturity_floor:0.6,maturity_range:0.4,maturity_days:1095,unknown_age_days:365,chain_step:0.03,chain_cap:1.15};
export const MODEL_VERSION = 'peer-radar-2';
export const EARLY_ROWS = 4000;
export const LIVE_ROWS = 24;
export interface FarmStep { text:string; cost:string; time:string }
export interface BoardRow extends SnapshotProtocol { rank:number; token_status:'pre-token'; age_days:number|null; low_value_usd:number; implied_value_usd:number; high_value_usd:number; model:{peer_multiple:number; p25_multiple:number; p75_multiple:number; peer_source:string; growth_pct:number; growth_multiplier:number; maturity_multiplier:number; chain_multiplier:number; age_days:number|null}; farm_steps:string[]; watchlist:boolean }
export type RadarRow = BoardRow;
export type LiveRow = SnapshotProtocol & { multiple:number };
export interface RadarData { as_of:string; source:string; floor_usd:number; model:ModelConstants; model_version:string; watchlist_size:number; watchlist_covered:number; board_size:number; early_size:number; live_size:number; global_multiple:number; global_peer_count:number; categories:Record<string,CategoryStats>; rows:RadarRow[]; live:LiveRow[] }
interface CategoryStats { name:string; peer_count:number; median_multiple:number|null; p25_multiple:number; peer_multiple:number; p75_multiple:number; peer_source:string; peers:LiveRow[]; candidate_count:number; implied_value_usd:number }
export class SnapshotError extends Error { constructor(message:string) { super(message); this.name='SnapshotError'; } }
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
const pct=(v:number[],q:number)=>{ const a=[...v].sort((x,y)=>x-y); if(!a.length)return null; const pos=(a.length-1)*q, lo=Math.floor(pos), hi=Math.ceil(pos); return a[lo]!+(a[hi]!-a[lo]!)*(pos-lo); };
const median=(v:number[])=>pct(v,0.5);
export function ageDays(asOf:string, listedAt:string|null):number|null { if (!listedAt) return null; const a=Date.parse(asOf), b=Date.parse(listedAt); return Number.isFinite(a)&&Number.isFinite(b)?Math.max(0,Math.floor((a-b)/86400000)):null; }
export function isPreToken(p:SnapshotProtocol):boolean { return p.mcap_usd===null && p.gecko_id===null && p.symbol===null; }
const VERSIONED=/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED_CATS=new Set(['CEX','Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC']);
const WRAPPED_OR_EXCHANGE=/\b(wrapped|staked|staking)\b|^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
export function isRankable(p:SnapshotProtocol):boolean { return isPreToken(p) && !EXCLUDED_CATS.has(p.category||'') && !VERSIONED.test(p.name) && !WRAPPED_OR_EXCHANGE.test(p.name); }
const category=(p:SnapshotProtocol)=>p.category || 'Other';
function peerData(snapshot:Snapshot, model:ModelConstants) {
  const live:LiveRow[]=snapshot.protocols.filter(p=>!isPreToken(p) && p.mcap_usd!==null && p.mcap_usd>0 && p.tvl_usd>0).map(p=>({...p,multiple:p.mcap_usd!/p.tvl_usd}));
  const globalRaw=median(live.map(p=>p.multiple));
  const global=clamp(globalRaw ?? 1,model.multiple_floor,model.multiple_cap);
  const gP25=clamp(pct(live.map(p=>p.multiple),0.25) ?? global*0.65,model.multiple_floor,model.multiple_cap);
  const gP75=clamp(pct(live.map(p=>p.multiple),0.75) ?? global*1.5,model.multiple_floor,model.multiple_cap);
  const groups:Record<string,CategoryStats>={};
  for (const p of snapshot.protocols) { const key=category(p); if (!groups[key]) groups[key]={name:key,peer_count:0,median_multiple:null,p25_multiple:gP25,peer_multiple:global,p75_multiple:gP75,peer_source:'global',peers:[],candidate_count:0,implied_value_usd:0}; }
  for (const key of Object.keys(groups)) { const peers=live.filter(p=>category(p)===key).sort((a,b)=>b.mcap_usd!-a.mcap_usd! || a.slug.localeCompare(b.slug)); const ms=peers.map(p=>p.multiple); const m=median(ms); const p25=peers.length>=3?clamp(pct(ms,0.25)??gP25,model.multiple_floor,model.multiple_cap):gP25; const p75=peers.length>=3?clamp(pct(ms,0.75)??gP75,model.multiple_floor,model.multiple_cap):gP75; Object.assign(groups[key]!,{peer_count:peers.length,median_multiple:m,p25_multiple:p25,peer_multiple:clamp(m ?? global,model.multiple_floor,model.multiple_cap),p75_multiple:p75,peer_source:m===null?'global':'category',peers:peers.slice(0,5)}); }
  return {live,global,groups};
}
export function impliedValue(p:SnapshotProtocol,asOf:string,model:ModelConstants=MODEL,peerMultiple=1) {
  const age=ageDays(asOf,p.listed_at); const growthPct=clamp(p.change_7d ?? 0,model.growth_floor,model.growth_cap);
  const growthMult=1+growthPct/100*model.growth_weight;
  const maturityMult=model.maturity_floor+clamp(age ?? model.unknown_age_days,0,model.maturity_days)/model.maturity_days*model.maturity_range;
  const chainMult=Math.min(model.chain_cap,1+Math.max(0,p.chains.length-1)*model.chain_step);
  const implied=Math.max(1,Math.round(p.tvl_usd*peerMultiple*growthMult*maturityMult*chainMult));
  return {implied,growthPct,growthMult,maturityMult,chainMult,age};
}
export function stepText(s:FarmStep):string { return `${s.text} Cost: ${s.cost}. Time: ${s.time}.`; }
export function farmSteps(p:SnapshotProtocol,age:number|null):FarmStep[] {
  const chain=p.chains[0] || 'the supported chain', c=(p.category || '').toLowerCase();
  const isMainnet=/^ethereum$/i.test(chain);
  const gasFund=isMainnet?'$25–$60 ETH for L1 gas; no deposit yet':'$2–$10 gas asset; no deposit yet';
  const gasTx=isMainnet?'$8–$25 L1 gas':'$0.05–$2.00 gas';
  const action=c.includes('lend')||c.includes('cdp')?'Supply assets to a core lending market and, if appropriate, make a small overcollateralized borrow':c.includes('dex')||c.includes('liquidity')?'Swap a small amount and provide balanced liquidity to a liquid pool':c.includes('bridge')?'Bridge a small stablecoin amount and use it on the destination':c.includes('stak')?'Stake the supported asset and retain the receipt token':c.includes('perpetual')||c.includes('derivative')?'Open and close a small, low-leverage position':c.includes('yield')||c.includes('vault')||c.includes('curator')?'Deposit into a core vault and retain its shares':c.includes('stable')?'Mint or deposit the supported stable asset':`Use a core ${p.category || 'protocol'} product with a small position`;
  const hold=age!==null && age<180?'6–8 weeks':'4–6 weeks';
  return [
    {text:`Prepare a dedicated wallet for ${p.name} on ${chain}; verify the app and fund it with the chain's gas asset.`,cost:gasFund,time:'10–15 minutes'},
    {text:`${action} on ${chain} using ${p.name}.`,cost:`$100–$500 capital plus ${gasTx}`,time:'15–30 minutes'},
    {text:`Repeat a relevant ${p.category || 'product'} action on ${chain} periodically and record transaction dates; eligibility is unconfirmed.`,cost:`${gasTx} per visit, with capital reused`,time:`10 minutes weekly for ${hold}`},
    {text:`Review position risks and any published rewards terms for ${p.name}, then withdraw when the plan ends.`,cost:`${gasTx} estimated exit fee; capital remains at risk`,time:`15 minutes after ${hold}`}
  ];
}
export function buildBoard(snapshot:Snapshot,model:ModelConstants=MODEL):BoardRow[] {
  const {groups}=peerData(snapshot,model); const watch=new Set(snapshot.watchlist);
  return snapshot.protocols.filter(p=>isRankable(p)||watch.has(p.slug)).map(p=>{
    const stats=groups[category(p)]!; const v=impliedValue(p,snapshot.as_of,model,stats.peer_multiple);
    const low=Math.max(1,Math.round(v.implied*(stats.p25_multiple/stats.peer_multiple)));
    const high=Math.max(v.implied,Math.round(v.implied*(stats.p75_multiple/stats.peer_multiple)));
    return {...p,rank:0,token_status:'pre-token' as const,age_days:v.age,low_value_usd:low,implied_value_usd:v.implied,high_value_usd:high,watchlist:watch.has(p.slug),model:{peer_multiple:stats.peer_multiple,p25_multiple:stats.p25_multiple,p75_multiple:stats.p75_multiple,peer_source:stats.peer_source,growth_pct:v.growthPct,growth_multiplier:v.growthMult,maturity_multiplier:v.maturityMult,chain_multiplier:v.chainMult,age_days:v.age},farm_steps:farmSteps(p,v.age).map(stepText)};
  }).sort((a,b)=>b.implied_value_usd-a.implied_value_usd || a.slug.localeCompare(b.slug)).map((r,i)=>({...r,rank:i+1}));
}
export function liveRows(snapshot:Snapshot):LiveRow[] { return peerData(snapshot,MODEL).live.sort((a,b)=>b.mcap_usd!-a.mcap_usd!).slice(0,LIVE_ROWS); }
export function radarRow(row:BoardRow):RadarRow { return row; }
export function buildRadar(snapshot:Snapshot,model:ModelConstants=MODEL):{board:BoardRow[];radar:RadarData} {
  const board=buildBoard(snapshot,model), peers=peerData(snapshot,model);
  for(const row of board) { const g=peers.groups[category(row)]!; g.candidate_count++; g.implied_value_usd+=row.implied_value_usd; }
  const liveSize=snapshot.protocols.filter(p=>!isPreToken(p)).length;
  return {board,radar:{as_of:snapshot.as_of,source:snapshot.source,floor_usd:snapshot.floor_usd,model,model_version:MODEL_VERSION,watchlist_size:snapshot.watchlist.length,watchlist_covered:board.filter(r=>r.watchlist).length,board_size:board.length,early_size:board.filter(r=>!r.watchlist).length,live_size:liveSize,global_multiple:peers.global,global_peer_count:peers.live.length,categories:peers.groups,rows:board,live:peers.live.sort((a,b)=>b.mcap_usd!-a.mcap_usd!).slice(0,LIVE_ROWS)}};
}
/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
