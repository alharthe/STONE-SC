import { createClient } from "npm:@supabase/supabase-js@2";
const URL=Deno.env.get("SUPABASE_URL")!,ANON=Deno.env.get("SUPABASE_ANON_KEY")!,SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
async function hasRole(admin:any,userId:string,sector:string,roles:string[]){const {data,error}=await admin.from("sector_memberships").select("role_key").eq("user_id",userId).eq("sector_id",sector).in("role_key",roles).maybeSingle();if(error)throw error;return !!data}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 try{
  const h=req.headers.get("Authorization")||"",token=h.startsWith("Bearer ")?h.slice(7):"";if(!token)return reply({error:"Authentication required"},401);
  const auth=createClient(URL,ANON,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:ad,error:ae}=await auth.auth.getUser(token);const user=ad?.user;if(ae||!user)return reply({error:"Invalid session"},401);
  const admin=createClient(URL,SERVICE,{auth:{persistSession:false,autoRefreshToken:false}}),body=await req.json(),action=String(body?.action||"");
  const {data:profile,error:profileError}=await admin.from("profiles").select("status").eq("id",user.id).single();if(profileError)throw profileError;if(profile.status!=="active")return reply({error:"Account activation required"},403);
  if(action==="request-document"){
   const type=String(body.document_type||""),allowed=["identity","license","job_card"];if(!allowed.includes(type))return reply({error:"Invalid document type"},400);
   const characterId=body.character_id?String(body.character_id):null;
   if(characterId){const {data,error}=await admin.from("characters").select("id").eq("id",characterId).eq("owner_id",user.id).maybeSingle();if(error)throw error;if(!data)return reply({error:"Character not found"},404)}
   const {data:existing,error:ee}=await admin.from("government_documents").select("id").eq("owner_id",user.id).eq("document_type",type).in("status",["pending","approved"]).limit(1);if(ee)throw ee;if(existing?.length)return reply({error:"There is already a pending or approved document of this type"},409);
   const {data,error}=await admin.from("government_documents").insert({owner_id:user.id,character_id:characterId,document_type:type,status:"pending",payload:{requested_by:user.id,requested_at:new Date().toISOString()}}).select("id,document_type,status,created_at").single();if(error)throw error;
   await admin.from("audit_events").insert({actor_id:user.id,event_type:"document.requested",target_type:"government_document",target_id:data.id,details:{document_type:type}});return reply({ok:true,document:data});
  }
  if(action==="request-bank-account"){
   const {data:existing,error:ee}=await admin.from("bank_accounts").select("id,status").eq("owner_id",user.id).in("status",["pending","active"]).limit(1);if(ee)throw ee;if(existing?.length)return reply({error:"You already have a pending or active account"},409);
   const random=new Uint32Array(2);crypto.getRandomValues(random);const accountNumber="SC"+String(random[0]).padStart(10,"0")+String(random[1]).padStart(10,"0");
   const {data,error}=await admin.from("bank_accounts").insert({owner_id:user.id,account_number:accountNumber,currency:"SC",balance:0,status:"pending"}).select("id,account_number,currency,balance,status,created_at").single();if(error)throw error;
   await admin.from("audit_events").insert({actor_id:user.id,event_type:"bank_account.requested",target_type:"bank_account",target_id:data.id,details:{}});return reply({ok:true,account:data});
  }
  if(action==="send-message"){
   const customerNumber=Number(body.recipient_customer_number),message=String(body.body||"").trim();
   if(!Number.isSafeInteger(customerNumber)||customerNumber<10||message.length<1||message.length>4000)return reply({error:"Enter a valid customer number and a message under 4000 characters"},400);
   const {data:recipient,error:re}=await admin.from("profiles").select("id").eq("customer_number",customerNumber).maybeSingle();if(re)throw re;if(!recipient)return reply({error:"Customer number not found"},404);if(recipient.id===user.id)return reply({error:"You cannot send a message to yourself"},400);
   const {data,error}=await admin.from("messages").insert({sender_id:user.id,recipient_id:recipient.id,body:message}).select("id,created_at").single();if(error)throw error;
   await admin.from("audit_events").insert({actor_id:user.id,event_type:"message.sent",target_type:"message",target_id:data.id,details:{recipient_customer_number:customerNumber}});return reply({ok:true,message:data});
  }
  if(action==="list-document-queue"){
   if(!await hasRole(admin,user.id,"government",["owner","director","deputy_director","admin","manager"]))return reply({error:"Government reviewer permission required"},403);
   const {data,error}=await admin.from("government_documents").select("id,owner_id,document_type,document_number,status,created_at,payload").eq("status","pending").order("created_at",{ascending:true}).limit(100);if(error)throw error;return reply({ok:true,items:data||[]});
  }
  if(action==="list-bank-queue"){
   if(!await hasRole(admin,user.id,"bank",["owner","director","admin","manager"]))return reply({error:"Bank reviewer permission required"},403);
   const {data,error}=await admin.from("bank_accounts").select("id,owner_id,account_number,currency,balance,status,created_at").eq("status","pending").order("created_at",{ascending:true}).limit(100);if(error)throw error;return reply({ok:true,items:data||[]});
  }
  if(action==="review-document"){
   if(!await hasRole(admin,user.id,"government",["owner","director","deputy_director","admin","manager"]))return reply({error:"Government reviewer permission required"},403);
   const id=String(body.document_id||""),status=String(body.status||"");if(!id||!["approved","rejected"].includes(status))return reply({error:"Invalid review request"},400);
   const patch:Record<string,unknown>={status,updated_at:new Date().toISOString()};if(status==="approved"){patch.document_number="SC-DOC-"+crypto.randomUUID().slice(0,8).toUpperCase();patch.issued_at=new Date().toISOString()}
   const {data,error}=await admin.from("government_documents").update(patch).eq("id",id).eq("status","pending").select("id,status,document_number").maybeSingle();if(error)throw error;if(!data)return reply({error:"Pending document not found"},404);
   await admin.from("audit_events").insert({actor_id:user.id,event_type:"document.reviewed",target_type:"government_document",target_id:id,details:{status}});return reply({ok:true,document:data});
  }
  if(action==="review-bank-account"){
   if(!await hasRole(admin,user.id,"bank",["owner","director","admin","manager"]))return reply({error:"Bank reviewer permission required"},403);
   const id=String(body.account_id||""),status=String(body.status||"");if(!id||!["active","suspended","closed"].includes(status))return reply({error:"Invalid account review"},400);
   const {data,error}=await admin.from("bank_accounts").update({status}).eq("id",id).eq("status","pending").select("id,status,account_number").maybeSingle();if(error)throw error;if(!data)return reply({error:"Pending account not found"},404);
   await admin.from("audit_events").insert({actor_id:user.id,event_type:"bank_account.reviewed",target_type:"bank_account",target_id:id,details:{status}});return reply({ok:true,account:data});
  }
  return reply({error:"Unknown action"},400);
 }catch(error){console.error("stone-sc-actions:",error);return reply({error:"Request failed. Please try again."},500)}
});