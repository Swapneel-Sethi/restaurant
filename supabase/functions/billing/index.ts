import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

async function sha256(value:string){
  const bytes=new TextEncoder().encode(value);
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,"0")).join("");
}

async function loadBill(billId:string,secureToken:string){
  const {data,error}=await supabase.from("bills").select("*").eq("id",billId).maybeSingle();
  if(error) throw error;
  if(!data) throw new Error("Bill not found");
  if(await sha256(secureToken)!==data.secure_token_hash) throw new Error("Invalid bill access token");
  return data;
}

async function generatePdf(bill:any){
  const {data:orders,error}=await supabase.from("orders").select("order_number,created_at,order_items(item_name_snapshot,quantity,line_total_paise,order_item_modifiers(modifier_name_snapshot,modifier_price_snapshot_paise))").eq("session_id",bill.session_id).order("created_at",{ascending:true});
  if(error) throw error;
  const doc=await PDFDocument.create();
  const page=doc.addPage([595,842]);
  const regular=await doc.embedFont(StandardFonts.Helvetica);
  const bold=await doc.embedFont(StandardFonts.HelveticaBold);
  let y=790;
  const money=(p:number)=>"Rs "+(p/100).toFixed(2);
  page.drawText("DineFlow",{x:40,y,size:22,font:bold,color:rgb(0.09,0.3,0.26)});
  y-=30;
  page.drawText("Invoice "+bill.invoice_number,{x:40,y,size:11,font:bold});
  y-=18;
  page.drawText("Generated "+new Date().toLocaleString("en-IN"),{x:40,y,size:9,font:regular,color:rgb(0.35,0.35,0.35)});
  y-=30;
  page.drawLine({start:{x:40,y},end:{x:555,y}});
  y-=24;
  for(const order of orders||[]){
    page.drawText("Order #"+order.order_number,{x:40,y,size:10,font:bold});
    y-=18;
    for(const item of order.order_items||[]){
      page.drawText(item.quantity+" × "+item.item_name_snapshot,{x:52,y,size:9,font:regular});
      page.drawText(money(item.line_total_paise),{x:470,y,size:9,font:regular});
      y-=15;
      for(const mod of item.order_item_modifiers||[]){
        page.drawText("  + "+mod.modifier_name_snapshot,{x:62,y,size:8,font:regular,color:rgb(0.35,0.35,0.35)});
        y-=12;
      }
    }
    y-=8;
  }
  y-=12;
  const rows=[["Subtotal",bill.subtotal_paise],["Discount",-bill.discount_paise],["Tax",bill.tax_paise],["Tip",bill.tip_paise],["Total",bill.total_paise]];
  for(const row of rows){
    const label=row[0] as string, value=row[1] as number;
    page.drawText(label,{x:360,y,size:10,font:label==="Total"?bold:regular});
    page.drawText(money(value),{x:470,y,size:10,font:label==="Total"?bold:regular});
    y-=18;
  }
  page.drawText("Payment verified by DineFlow",{x:40,y:50,size:8,font:regular,color:rgb(0.42,0.42,0.42)});
  return await doc.save();
}

async function sendEmail(bill:any,signedUrl:string){
  const key=Deno.env.get("RESEND_API_KEY");
  const to=bill.snapshot?.customer_email;
  if(!key||!to) return {status:"NOT_CONFIGURED",provider:"RESEND"};
  const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({
    from:Deno.env.get("RECEIPT_FROM_EMAIL")||"receipts@dineflow.app",
    to:[to],
    subject:"Your DineFlow receipt "+bill.invoice_number,
    html:"<p>Your payment is complete.</p><p>Invoice <strong>"+bill.invoice_number+"</strong></p><p><a href=\""+signedUrl+"\">View receipt</a></p>"
  })});
  if(!r.ok) return {status:"FAILED",provider:"RESEND",error:await r.text()};
  const body=await r.json();
  return {status:"SENT",provider:"RESEND",provider_message_id:body.id};
}

async function sendSms(bill:any,signedUrl:string){
  const sid=Deno.env.get("TWILIO_ACCOUNT_SID");
  const token=Deno.env.get("TWILIO_AUTH_TOKEN");
  const from=Deno.env.get("TWILIO_FROM_NUMBER");
  const to=bill.snapshot?.customer_phone;
  if(!sid||!token||!from||!to) return {status:"NOT_CONFIGURED",provider:"TWILIO"};
  const auth=btoa(sid+":"+token);
  const body=new URLSearchParams({From:from,To:to,Body:"DineFlow receipt "+bill.invoice_number+": "+signedUrl});
  const r=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+sid+"/Messages.json",{method:"POST",headers:{Authorization:"Basic "+auth,"Content-Type":"application/x-www-form-urlencoded"},body});
  if(!r.ok) return {status:"FAILED",provider:"TWILIO",error:await r.text()};
  const j=await r.json();
  return {status:"SENT",provider:"TWILIO",provider_message_id:j.sid};
}

Deno.serve(async(req)=>{
  try{
    if(req.method!=="POST") return new Response("POST required",{status:405});
    const body=await req.json();
    const bill=await loadBill(body.bill_id,body.secure_token);
    if(!bill.storage_path){
      const pdf=await generatePdf(bill);
      const path=bill.restaurant_id+"/"+bill.invoice_number+".pdf";
      const {error}=await supabase.storage.from("bills").upload(path,pdf,{contentType:"application/pdf",upsert:true});
      if(error) throw error;
      await supabase.from("bills").update({storage_path:path,generated_at:new Date().toISOString()}).eq("id",bill.id);
      bill.storage_path=path;
    }
    const {data:signed,error:signedError}=await supabase.storage.from("bills").createSignedUrl(bill.storage_path,900);
    if(signedError) throw signedError;

    if(body.action==="deliver"){
      const [email,sms]=await Promise.all([sendEmail(bill,signed.signedUrl),sendSms(bill,signed.signedUrl)]);
      return new Response(JSON.stringify({ok:true,url:signed.signedUrl,email,sms}),{headers:{"content-type":"application/json"}});
    }
    return new Response(JSON.stringify({ok:true,url:signed.signedUrl}),{headers:{"content-type":"application/json"}});
  }catch(error){
    return new Response(JSON.stringify({ok:false,error:error instanceof Error?error.message:String(error)}),{status:400,headers:{"content-type":"application/json"}});
  }
});