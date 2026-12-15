import {REPORT_COLUMNS} from './classMonitorWorkbook.js';
export const TITLE_CSV_COLUMNS=[...REPORT_COLUMNS,'Lesson ID','Download ID'];
export const MAX_TITLE_CSV_BYTES=12*1024*1024;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
// Prefix risky spreadsheet text with an apostrophe; escape existing apostrophes
// too, so decoding remains lossless (including titles that literally start ').
const riskyText=value=>value.startsWith("'")||/^[\t\r\n]|^\s*[=+\-@]/.test(value);
const encodeText=value=>riskyText(value)?"'"+value:value;
const decodeText=value=>value.startsWith("'")&&riskyText(value.slice(1))?value.slice(1):value;
const quoted=value=>'"'+value.replaceAll('"','""')+'"';
export function makeLessonTitleCsv(download){
 if(download?.contractVersion!==1||!uuid(download.downloadId)||!Array.isArray(download.rows)||download.rows.length>2000)throw Error('The lesson-title download is incomplete.');
 const matrix=[TITLE_CSV_COLUMNS,...download.rows.map(r=>{
  if(r.downloadId!==download.downloadId||!uuid(r.lessonId)||!Array.isArray(r.cells)||r.cells.length!==6||r.cells.some(c=>typeof c!=='string')||r.cells[5]!=='Lesson')throw Error('The lesson-title download is incomplete.');
  return [...r.cells.map(encodeText),r.lessonId,r.downloadId];
 })];
 const text='\uFEFF'+matrix.map(row=>row.map(quoted).join(',')).join('\r\n')+'\r\n';
 if(new TextEncoder().encode(text).length>MAX_TITLE_CSV_BYTES)throw Error('The full-year file is too large to import safely. No titles were changed.');
 return text;
}
export function parseLessonTitleCsv(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_TITLE_CSV_BYTES)throw Error('Choose a lesson-title CSV file of up to 12 MB.');
 if(text.charCodeAt(0)===0xfeff)text=text.slice(1);
 const rows=[];let row=[],cell='',inside=false,after=false,start=true;
 const finish=()=>{row.push(cell);cell='';start=true;after=false;};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(inside){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{inside=false;after=true;}}else cell+=c;continue;}
  if(c==='"'){if(!start||after)throw Error('The CSV contains an invalid quoted field.');inside=true;start=false;continue;}
  if(c===','){finish();continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;finish();rows.push(row);row=[];if(rows.length>2001)throw Error('The CSV has too many lesson rows.');continue;}
  if(after)throw Error('The CSV contains text after a closing quote.');cell+=c;start=false;
 }
 if(inside)throw Error('The CSV has an unfinished quoted field.');
 if(row.length||cell||after){finish();rows.push(row);}
 if(JSON.stringify(rows.shift())!==JSON.stringify(TITLE_CSV_COLUMNS))throw Error('Use the unchanged columns from a Plannix lesson-title CSV download.');
 if(!rows.length||rows.length>2000)throw Error('The CSV must contain the full downloaded set of lesson rows.');
 const ids=new Set();let downloadId;
 const result=rows.map(values=>{
  if(values.length!==8)throw Error('Every CSV row must have all eight columns.');
  const cells=values.slice(0,6).map(decodeText),lessonId=values[6],fileId=values[7];
  if(!uuid(lessonId)||!uuid(fileId)||ids.has(lessonId)||downloadId&&downloadId!==fileId||cells[5]!=='Lesson')throw Error('The CSV has duplicate, altered or incompatible lesson identity fields.');
  if(cells[3].length>200)throw Error('Keep lesson titles within 200 characters.');
  ids.add(lessonId);downloadId=fileId;return {lessonId,downloadId:fileId,cells};
 });
 return {downloadId,rows:result};
}
export const titleCsvFilename=(year,classId)=>`lesson-titles-${year}-${classId}.csv`;

export async function readLessonTitleFile(file){
 if(file.size>MAX_TITLE_CSV_BYTES)throw Error('Choose a lesson-title CSV file of up to 12 MB.');
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}catch{throw Error('Use a UTF-8 CSV file downloaded from Plannix, with its original columns.');}
 return parseLessonTitleCsv(text);
}
