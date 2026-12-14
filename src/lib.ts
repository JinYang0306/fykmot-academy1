import {createClient} from '@supabase/supabase-js';
const url=import.meta.env.VITE_SUPABASE_URL as string|undefined;const key=import.meta.env.VITE_SUPABASE_ANON_KEY as string|undefined;
export const supabase=url&&key?createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true}}):null;
export const configured=Boolean(supabase);

// Host access requires an authenticated Supabase user. Create a persistent
// anonymous session for visitors who have not signed in yet.
export const authReady=supabase
  ? (async()=>{
      const {data:{session},error}=await supabase.auth.getSession();
      if(error)throw error;
      if(!session){
        const {error:signInError}=await supabase.auth.signInAnonymously();
        if(signInError)throw signInError;
      }
    })()
  : Promise.resolve();
