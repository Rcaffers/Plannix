import {useEffect,useRef,useState} from 'react';
import './DurationPicker.css';

const ROW_HEIGHT=44;
export default function DurationPicker({id,label,value,min,max,onChange,disabled=false,describedBy}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState(value);
 const trigger=useRef(null),dialog=useRef(null),roller=useRef(null),scrollTimer=useRef(),digits=useRef({text:'',at:0});
 const bounded=n=>Math.max(min,Math.min(max,n));
 const atScroll=()=>bounded(min+Math.round((roller.current?.scrollTop||0)/ROW_HEIGHT));
 const choose=n=>{const next=bounded(n);setSelected(next);if(roller.current)roller.current.scrollTop=(next-min)*ROW_HEIGHT;};
 const close=()=>{clearTimeout(scrollTimer.current);dialog.current?.close();setOpen(false);trigger.current?.focus();};
 const confirm=()=>{onChange(atScroll());close();};
 useEffect(()=>{
  if(!open)return;
  dialog.current.showModal();roller.current.scrollTop=(value-min)*ROW_HEIGHT;roller.current.focus();
  return()=>{clearTimeout(scrollTimer.current);dialog.current?.close();};
 },[open]);
 const keyDown=event=>{
  const offsets={ArrowUp:-1,ArrowDown:1,PageUp:-10,PageDown:10};
  if(event.key in offsets){event.preventDefault();digits.current={text:'',at:0};choose(selected+offsets[event.key]);}
  else if(event.key==='Home'||event.key==='End'){event.preventDefault();choose(event.key==='Home'?min:max);}
  else if(event.key==='Enter'){event.preventDefault();confirm();}
  else if(/^\d$/.test(event.key)&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
   event.preventDefault();const now=Date.now(),text=(now-digits.current.at<800?digits.current.text:'')+event.key;
   digits.current={text,at:now};const number=Number(text);if(number>=min&&number<=max)choose(number);
  }
 };
 return <><button ref={trigger} id={id} type="button" className="duration-picker-trigger" disabled={disabled}
  aria-label={`${label}: ${value} ${value===1?'minute':'minutes'}`} aria-describedby={describedBy} aria-haspopup="dialog" aria-expanded={open}
  onClick={()=>{setSelected(value);digits.current={text:'',at:0};setOpen(true);}}>
  <span id={`${id}-value`}>{value} {value===1?'minute':'minutes'}</span><span aria-hidden="true">↕</span>
 </button>
 {open&&<dialog ref={dialog} className="duration-picker-dialog" aria-labelledby={`${id}-heading`} onCancel={event=>{event.preventDefault();close();}}>
  <h2 id={`${id}-heading`}>{label}</h2>
  <p id={`${id}-instructions`} className="settings-hint">Scroll to choose minutes, or use the arrow keys. Each step is one minute.</p>
  <div className="duration-picker-window"><div ref={roller} className="duration-picker-roller" role="listbox" tabIndex={0}
   aria-label={`${label} in minutes`} aria-describedby={`${id}-instructions`} aria-activedescendant={`${id}-option-${selected}`}
   onKeyDown={keyDown} onScroll={()=>{clearTimeout(scrollTimer.current);scrollTimer.current=setTimeout(()=>setSelected(atScroll()),120);}}>
   {Array.from({length:max-min+1},(_,i)=>min+i).map(minutes=><div key={minutes} id={`${id}-option-${minutes}`} role="option" aria-selected={selected===minutes}
    className="duration-picker-option" onClick={()=>choose(minutes)}>{minutes} {minutes===1?'minute':'minutes'}</div>)}
  </div></div>
  <p className="visually-hidden" role="status" aria-atomic="true">{selected} {selected===1?'minute':'minutes'} selected</p>
  <div className="duration-picker-step"><button type="button" className="settings-reset" aria-label={`Decrease ${label.toLowerCase()} by one minute`} disabled={selected===min} onClick={()=>choose(selected-1)}>−</button>
   <span>{min}–{max} minutes</span><button type="button" className="settings-reset" aria-label={`Increase ${label.toLowerCase()} by one minute`} disabled={selected===max} onClick={()=>choose(selected+1)}>+</button></div>
  <div className="duration-picker-actions"><button type="button" className="settings-reset" onClick={close}>Cancel</button><button type="button" className="settings-save" onClick={confirm}>Use duration</button></div>
 </dialog>}</>;
}
