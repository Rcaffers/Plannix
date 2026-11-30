import {useEffect,useState} from 'react';
import './LoadingSpinner.css';

// The reserved slot stays in the layout while idle. A short request never
// flashes an indicator; the status is announced only once it becomes visible.
export default function LoadingSpinner({active=true,delayMs=200,label='Loading…',className=''}) {
 const [ready,setReady]=useState(false);
 useEffect(()=>{
  setReady(false);
  if(!active)return;
  const timer=setTimeout(()=>setReady(true),Math.max(0,delayMs));
  return()=>clearTimeout(timer);
 },[active,delayMs]);
 const visible=active&&ready;
 return <span className={`loading-spinner ${className}`.trim()} data-visible={visible?'true':'false'}>
  <span className="loading-spinner__icon" aria-hidden="true"/>
  <span className="loading-spinner__status" role="status" aria-live="polite" aria-atomic="true">{visible?label:''}</span>
 </span>;
}
