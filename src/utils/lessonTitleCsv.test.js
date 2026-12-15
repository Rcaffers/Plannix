import test from 'node:test';import assert from 'node:assert/strict';
import {makeLessonTitleCsv,parseLessonTitleCsv,readLessonTitleFile,TITLE_CSV_COLUMNS} from './lessonTitleCsv.js';
const id=n=>`01000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const download=()=>({contractVersion:1,downloadId:id(1),rows:[{lessonId:id(2),downloadId:id(1),cells:['02/09/2026','Period 1','Old class','Existing, "title"','Notes\r\nwith a second line','Lesson']},{lessonId:id(3),downloadId:id(1),cells:['02/12/2026','Period 2','New class','Future title','Unicode 🎓 notes','Lesson']}]});
test('full-year CSV uses report columns plus stable IDs and losslessly round-trips titles/notes',()=>{
 const doc=download(),text=makeLessonTitleCsv(doc);assert.ok(text.startsWith('\uFEFF'));assert.deepEqual(TITLE_CSV_COLUMNS.slice(0,6),['Date','Period','Class','Lesson title','Notes','Entry type']);assert.deepEqual(parseLessonTitleCsv(text),{downloadId:doc.downloadId,rows:doc.rows});assert.ok(text.includes('02/09/2026'));assert.ok(text.includes('Existing, ""title""'));
});
test('spreadsheet formula-like and apostrophe text exports safely without changing stored text',()=>{
 for(const title of [' =1+1','\t=1+1','=1+1','+1','-1','@SUM(A1)',"'literal","'=literal",'\tvalue','\nvalue']){const doc=download();doc.rows[0].cells[3]=title;const text=makeLessonTitleCsv(doc);assert.deepEqual(parseLessonTitleCsv(text).rows[0].cells,doc.rows[0].cells);assert.ok(text.includes('"\''));}
});
test('malformed, renamed, truncated, duplicate and mixed files are rejected',()=>{
 const text=makeLessonTitleCsv(download());
 for(const bad of [text.replace('Lesson ID','Class ID'),text.replace(/"Lesson"/, '"Cancelled"'),text.slice(0,-5),text.replace(id(3),id(2)),text.replace(id(1),id(4)),text+'invalid\n',text.replace('"Period 1"','"Period 1"trailing')])assert.throws(()=>parseLessonTitleCsv(bad));
});
test('UTF-8, CRLF, multiline notes and reordered complete rows are accepted by identity',()=>{
 const doc=download();doc.rows.reverse();assert.deepEqual(parseLessonTitleCsv(makeLessonTitleCsv(doc)).rows,doc.rows);
});
test('blank titles are passed to the server as blank, not client-side clearing instructions',()=>{
 const doc=download();doc.rows[0].cells[3]='';assert.equal(parseLessonTitleCsv(makeLessonTitleCsv(doc)).rows[0].cells[3],'');
});
test('title limits and file size bounds reject before any API call',()=>{
 const doc=download();doc.rows[0].cells[3]='x'.repeat(201);assert.throws(()=>parseLessonTitleCsv(makeLessonTitleCsv(doc)),/200/);assert.throws(()=>parseLessonTitleCsv('x'.repeat(12*1024*1024+1)),/12 MB/);
});


test('binary and non-UTF8 uploads fail before parsing or previewing',async()=>{
 await assert.rejects(readLessonTitleFile({size:2,arrayBuffer:async()=>new Uint8Array([0xff,0xfe]).buffer}),/UTF-8/);
});
