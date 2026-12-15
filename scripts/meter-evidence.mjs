import { writeFileSync } from 'node:fs';
import { makeMeter, signReading, makeVerifier, verifyReading } from '../src/meter-oracle.mjs';
const flats=[{id:'A',on:true,loadBand:2},{id:'B',on:false,loadBand:1},{id:'C',on:true,loadBand:3}];
const m=makeMeter('lekki-compound-1'), v=makeVerifier(m.compoundId,m.publicKey);
let accepted=0; const readings=[];
for(let i=0;i<55;i++){const r=signReading(m,{generatorOn:true,litresUsed:0.133,flats});readings.push(r);if(verifyReading(v,r).ok)accepted++;}
const attacks={};
const m2=makeMeter('lekki-compound-1'),v2=makeVerifier(m2.compoundId,m2.publicKey);
const r1=signReading(m2,{generatorOn:true,litresUsed:0.133,flats});verifyReading(v2,r1);
attacks.replay=verifyReading(v2,r1).reason;
const r2=signReading(m2,{generatorOn:true,litresUsed:0.133,flats});
attacks.inflatedLitres=verifyReading(v2,{...r2,litresUsed:9.9}).reason;
attacks.absentFlatFlippedOn=verifyReading(v2,{...r2,flats:flats.map(f=>({...f,on:true}))}).reason;
const fake=makeMeter('lekki-compound-1');
const v3=makeVerifier(m.compoundId,m.publicKey);attacks.forgedMeter=verifyReading(v3,signReading(fake,{generatorOn:true,litresUsed:0.133,flats})).reason;
const out={prototype:'Ed25519 signed hash chained minute readings, simulated meter key, no hardware',
 minutesSigned:55,minutesAccepted:accepted,attacks,
 firstHash:readings[0].hash,lastHash:readings.at(-1).hash,generatedAt:new Date().toISOString()};
writeFileSync(new URL('../evidence/meter-oracle.json',import.meta.url),JSON.stringify(out,null,2));
console.log(JSON.stringify(out,null,2));
