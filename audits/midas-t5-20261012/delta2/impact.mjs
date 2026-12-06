import { LocalBackend } from '/Users/matissdornier/.npm/_npx/e46929201c1128dd/node_modules/gitnexus/dist/mcp/local/local-backend.js';
import { writeFileSync } from 'node:fs';
const backend = new LocalBackend();
if (!await backend.init()) throw Error('No index');
const targets = {
 'read-transport': ['retryAfterMs', 'createJsonReader', 'load', 'readJSON'],
 'coingecko': ['fetchCoinGecko', 'getPrice', 'getMarketData', 'getHistoricalPrices', 'getTrending'],
 'fear-greed': ['fetchFearGreed', 'parseEntry', 'getCurrentIndex', 'getHistorical', 'fearGreedToSignal'],
 'coinmarketcap': ['cmcFetch', 'fetchQuote', 'fetchTopListings', 'fetchGlobalMetrics'],
 'etherscan': ['esFetch', 'fetchWhaleTxs', 'fetchEthPrice', 'fetchGasOracle'],
 'defillama': ['fetchDeFiLlama', 'getTVL', 'getChainTVL', 'getProtocols', 'getTopProtocolsByChain', 'analyzeTVLTrend'],
 'provider-validation': ['assertRecord', 'assertFinite', 'assertFreshTimestamp'],
};
for (const [file, names] of Object.entries(targets)) for (const target of names) {
 const result = await backend.callTool('impact', { target, direction: 'upstream', file_path: `src/lib/data/${file}.ts`, repo: 'midas-t5-20261012' });
 writeFileSync(`audits/midas-t5-20261012/delta2/impact-${file}-${target}.json`, JSON.stringify(result, null, 2)+'\n');
 console.log(JSON.stringify({file,target,risk:result.risk,summary:result.summary,error:result.error}));
}
process.exit(0);
