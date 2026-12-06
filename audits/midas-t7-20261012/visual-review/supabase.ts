import { profile } from './auth';
const chain = { update: () => chain, select: () => chain, eq: () => chain,
  single: async () => ({data:profile,error:new URLSearchParams(location.search).get('scenario')==='error'?new Error('Synthetic failure'):null}) };
export const createClient = () => ({from:()=>chain,auth:{signOut:async()=>({error:null})}});
