'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),z=require('node:zlib'),api=require('./pack-adapter.js');
const input=fs.readFileSync(0).toString('utf8'),job=JSON.parse(input);
const raw=Buffer.from(job.utf8,'utf8');
if(raw.length>api.maxFile||crypto.createHash('sha256').update(raw).digest('hex')!==job.approval.sha256)throw Error('Public pack hash differs from independent approval');
const pack=api.normalize(JSON.parse(job.utf8),new Map(job.counts),{publicReview:job.approval});
const json=Buffer.from(JSON.stringify(pack.chapters)+'\n'),packed=z.brotliCompressSync(json,{params:{[z.constants.BROTLI_PARAM_QUALITY]:5,[z.constants.BROTLI_PARAM_MODE]:z.constants.BROTLI_MODE_TEXT}});
process.stdout.write(JSON.stringify({meta:pack.meta,packed:packed.toString('base64')}));
