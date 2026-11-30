// Local-only UI rehearsal. Real SQL protocol verification is separate.
import {createServer} from 'vite';import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
const server=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,plugins:[react(),{name:'published-planning-preview',enforce:'pre',resolveId(source,importer){if(importer?.endsWith('/TimetableEvents.jsx')&&source==='../utils/eventApi.js')return '\0planning-events';},load(id){if(id==='\0planning-events')return 'export const eventApi={list:async()=>({events:[]})};';},transformIndexHtml:html=>html.replace('/src/main.jsx','/src/components/PublishedPlanning.preview.jsx')}],server:{host:'127.0.0.1',port:0}});
await server.listen();console.log('PUBLISHED_PLANNING_PREVIEW='+server.resolvedUrls.local[0]+'timetable');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await server.close();process.exit(0)});
