import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

async function hmacHex(secret:string, body:string){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(body));
  return Array.from(new Uint8Array(signature)).map(x=>x.toString(16).padStart(2,"0")).join("");
}

Deno.serve(async(req)=>{
  try{
    if(req.method!=="POST")return new Response("method not allowed",{status:405});
    const raw=await req.text();
    const signature=req.headers.get("x-razorpay-signature")||"";
    const secret=Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
    if(!secret)return new Response(JSON.stringify({ok:false,error:"RAZORPAY_WEBHOOK_SECRET not configured"}),{status:503});
    const expected=await hmacHex(secret,raw);
    if(expected!==signature)return new Response(JSON.stringify({ok:false,error:"invalid signature"}),{status:401});
    const payload=JSON.parse(raw);
    const eventId=payload?.id || payload?.event_id || null;
    if(eventId){
      const {error:insertError}=await supabase.from("payment_events").insert({
        provider_event_id:eventId,
        event_type:payload?.event||"unknown",
        verified:true,
        payload
      });
      if(insertError && insertError.code!=="23505")throw insertError;
      if(insertError?.code==="23505")return new Response(JSON.stringify({ok:true,duplicate:true}),{status:200});
    }

    const event=payload?.event||"";
    const entity=payload?.payload?.payment?.entity;
    const orderEntity=payload?.payload?.order?.entity;
    const providerOrderId=entity?.order_id || orderEntity?.id;
    const providerPaymentId=entity?.id || null;

    if((event==="payment.captured" || event==="order.paid") && providerOrderId){
      const {data,error}=await supabase.rpc("mark_razorpay_payment_paid",{
        p_provider_order_id:providerOrderId,
        p_provider_payment_id:providerPaymentId,
        p_signature:signature,
        p_payload:payload
      });
      if(error)throw error;
      return new Response(JSON.stringify({ok:true,result:data}),{status:200,headers:{"content-type":"application/json"}});
    }

    if(event==="payment.failed" && providerOrderId){
      const {data,error}=await supabase.rpc("mark_razorpay_payment_failed",{
        p_provider_order_id:providerOrderId,
        p_provider_payment_id:providerPaymentId,
        p_signature:signature,
        p_payload:payload
      });
      if(error)throw error;
      return new Response(JSON.stringify({ok:true,result:data}),{status:200,headers:{"content-type":"application/json"}});
    }

    return new Response(JSON.stringify({ok:true,ignored:true,event}),{status:200,headers:{"content-type":"application/json"}});
  }catch(error){
    return new Response(JSON.stringify({ok:false,error:error instanceof Error?error.message:String(error)}),{status:500,headers:{"content-type":"application/json"}});
  }
});