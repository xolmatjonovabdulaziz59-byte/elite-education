const { workerData }=require('node:worker_threads');
const {port,connectionString,testPath}=workerData;
let client,disconnected=false,inTransaction=false;
async function connect(){
  if(testPath){
    const {PGlite}=require('@electric-sql/pglite');
    client=new PGlite(testPath);
    await client.waitReady;
  }else{
    const {Client,types}=require('pg');
    types.setTypeParser(20, v=>Number(v));
    types.setTypeParser(1700, v=>Number(v));
    client=new Client({connectionString,connectionTimeoutMillis:15000,statement_timeout:20000,keepAlive:true,
      enableChannelBinding:true,ssl:{rejectUnauthorized:true}});
    client.on('error',()=>{disconnected=true;});
    await client.connect();
  }
  disconnected=false;
}
port.on('message',async ({op,sql,params,signal})=>{
  let result;
  try {
    if(op==='close'){
      if(client)await (testPath?client.close():client.end());
      result={ok:true,rows:[],rowCount:0};
    }else{
      if(disconnected&&inTransaction){
        if(/^ROLLBACK$/i.test(sql)){inTransaction=false;result={ok:true,rows:[],rowCount:0};}
        else throw Object.assign(Error('PostgreSQL transaction connection lost'),{code:'08006'});
      }
      if(!result){
        if(!client||disconnected){if(client&&!testPath) await client.end().catch(()=>{});await connect();}
        const args=params.map(v=>v instanceof Uint8Array?Buffer.from(v):v);
        const r=await client.query(sql,args);
        if(/^BEGIN$/i.test(sql))inTransaction=true;
        if(/^(COMMIT|ROLLBACK)$/i.test(sql))inTransaction=false;
        const rows=r.rows||[];
        // PostgreSQL NUMERIC/int8 is a decimal string in some drivers.
        for(const field of r.fields||[])if([20,1700].includes(field.dataTypeID))for(const row of rows)if(row[field.name]!==null)row[field.name]=Number(row[field.name]);
        result={ok:true,rows,rowCount:r.rowCount??r.affectedRows??0};
      }
    }
  }catch(e){
    // No query text, parameters, connection strings or provider DETAIL in logs.
    if(!testPath&&(!client||/^08/.test(String(e.code||''))||['ECONNRESET','ECONNREFUSED','ETIMEDOUT','57P01'].includes(e.code)))disconnected=true;
    result={ok:false,code:e.code,message:testPath?String(e.message):'PostgreSQL query failed ('+(e.code||'connection')+')'};
  }
  port.postMessage(result);Atomics.store(signal,0,1);Atomics.notify(signal,0);
});
