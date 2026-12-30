const PRODUCTION_URL='https://uywwyycftsklxmncognu.supabase.co';
export const isProductionVideoBackend=(url:unknown)=>url===PRODUCTION_URL;
export const productionVideoBackend=isProductionVideoBackend(import.meta.env?.VITE_SUPABASE_URL);
