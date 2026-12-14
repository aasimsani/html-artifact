// Benchmark graphs from the layout research: a 12-node DAG, a 40-node dbt-style lineage, and 25 nodes in
// three clusters with a cycle. The seeded generator keeps the 40-node graph the same on every run.
const mk = (ids, edges, cl = {}) => ({
  nodes: ids.map(id => ({ id, w: Math.max(60, id.length * 7.2 + 24), h: 30, cluster: cl[id] })),
  edges: edges.map(([from, to]) => ({ from, to })),
});
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

// 12-node DAG
export const g12 = mk('a b c d e f g h i j k l'.split(' '),
  [['a','b'],['a','c'],['a','d'],['b','e'],['c','e'],['c','f'],['d','f'],['d','g'],['e','h'],['f','h'],['f','i'],['g','i'],['h','j'],['i','j'],['i','k'],['a','h'],['b','l'],['j','l'],['k','l'],['d','k']]);

// 40-node dbt-like lineage: 8 sources, 9 staging, 11 intermediate, 8 marts, 4 exposures
const src = Array.from({ length: 8 }, (_, i) => `raw_${['orders','customers','payments','products','events','sessions','refunds','ads'][i]}`);
const stg = src.map(s => 'stg_' + s.slice(4)).concat(['stg_calendar']);
const int = ['int_order_items','int_customer_ltv','int_payments_pivot','int_sessionized','int_attribution','int_refund_rate','int_product_margin','int_cohorts','int_daily_spend','int_funnel','int_ltv_cac'];
const mart = ['fct_orders','dim_customers','dim_products','fct_revenue','fct_marketing','fct_funnel','mart_finance','mart_growth'];
const exp = ['exp_exec_dash','exp_finance_report','exp_growth_dash','exp_ml_features'];
const e40 = [];
src.forEach((s, i) => e40.push([s, stg[i]]));
const link = (froms, tos, n) => tos.forEach(t => { const k = 1 + Math.floor(rnd() * n); const pool = [...froms]; for (let j = 0; j < k && pool.length; j++) e40.push([pool.splice(Math.floor(rnd() * pool.length), 1)[0], t]); });
link(stg, int, 3); link(int.concat(stg.slice(0, 4)), mart, 3);
e40.push(['stg_calendar','fct_revenue'],['stg_calendar','int_cohorts'],['int_ltv_cac','mart_growth']);
link(mart, exp, 3);
export const g40 = mk([...src, ...stg, ...int, ...mart, ...exp], e40);

// 25 nodes, 3 clusters, one cycle (retry -> queue -> worker -> retry) plus a cross-cluster back edge
const cl = {};
const A = ['web','gateway','auth','session','rate_limit','router','cache_edge'], B = ['queue','worker','retry','scheduler','dlq','notifier','metrics_agg','batcher'], C = ['orders_db','users_db','search_idx','blob','replica','backup','audit_log','warehouse','reporter','alerts'];
A.forEach(x => cl[x] = 'edge'); B.forEach(x => cl[x] = 'jobs'); C.forEach(x => cl[x] = 'data');
export const g25 = mk([...A, ...B, ...C], [
  ['web','gateway'],['gateway','auth'],['gateway','rate_limit'],['auth','session'],['rate_limit','router'],['session','router'],['router','cache_edge'],
  ['router','queue'],['cache_edge','users_db'],['queue','worker'],['worker','retry'],['retry','queue'],['scheduler','queue'],['worker','dlq'],['worker','notifier'],['batcher','worker'],['scheduler','batcher'],['worker','metrics_agg'],
  ['worker','orders_db'],['worker','search_idx'],['orders_db','replica'],['users_db','replica'],['replica','backup'],['orders_db','audit_log'],['search_idx','blob'],['replica','warehouse'],['warehouse','reporter'],['metrics_agg','warehouse'],['reporter','alerts'],['alerts','notifier'],['auth','users_db'],['dlq','audit_log'],
], cl);
