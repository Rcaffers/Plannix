// Local synthetic settings navigation, with all reads controlled and writes disabled.
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createBrowserRouter,RouterProvider,useLocation,Link} from 'react-router-dom';
import {AcademicYearContextValue} from '../context/AcademicYearContext';
import {TimetableLayoutContextValue} from '../context/TimetableLayoutContext';
import {ClassContextValue} from '../context/ClassContext';
import {TimetableSessionContextValue} from '../context/TimetableSessionContext';
import Header from '../components/Header';
import PersonalDraftSetup from './PersonalDraftSetup';
import Settings from './Settings';import AcademicYear from './AcademicYear';import Classes from './Classes';import Events from './Events';import Notifications from './Notifications';
import {ids,year,layoutValue,classValue,sessionValue,policy,read} from '../../server/testing/settingsNavigationPreviewServices';
import '../styles/base.css';import '../styles/accessibility.css';import '../App.css';
const routes=['/settings','/settings/academic-year','/classes','/classes/input','/settings/events','/settings/notifications'];
function Preview(){
 const loc=useLocation();const [yearLoading,setYearLoading]=useState(true);const [delay,setDelay]=useState(policy.delay);const [failure,setFailure]=useState(policy.fail);
 useEffect(()=>{let current=true;read('year').then(()=>{if(current)setYearLoading(false);});return()=>{current=false;};},[]);
 const academic={organisationId:ids.org,selectedAcademicYearId:ids.year,academicYears:[year],academicYear:year,isLoading:yearLoading,isSaving:false,error:'',registerAcademicYearChangeGuard:()=>()=>{},reloadAcademicYear:()=>read('year'),selectAcademicYear:async()=>{},createAcademicYear:()=>{},saveAcademicYear:async()=>{throw Error('Preview is read-only');}};
 // These are test controls, never imported by the production router.
 window.__settingsNavigation={policy,setPolicy:next=>{Object.assign(policy,next);setDelay(policy.delay);setFailure(policy.fail);}};
 const path=loc.pathname;const page=path==='/settings'?<Settings userId={ids.user}/>:path==='/settings/academic-year'?<AcademicYear userId={ids.user}/>:<Classes/>;
 return <><Header user={{id:ids.user,name:'Synthetic review'}} isAuthLoading={false}/><aside style={{padding:'16px',background:'#ffefbe'}}>Local synthetic Settings navigation · notifications disabled · writes disabled.
 <label> Read delay <select aria-label="Local read delay" value={delay} onChange={e=>{policy.delay=Number(e.target.value);setDelay(policy.delay);}}><option value="0">Fast</option><option value="800">Slow (800 ms)</option><option value="2000">Very slow (2 s)</option></select></label>
 <label> Fail read <select aria-label="Local read failure" value={failure} onChange={e=>{policy.fail=e.target.value;setFailure(policy.fail);}}>{['','workspace','events','notifications','summary','rooms'].map(v=><option key={v} value={v}>{v||'None'}</option>)}</select></label>
 <p>Choose a delay, then switch Settings tabs. Reload a direct link with ?delay=800 for a slow first load. <Link to="/settings?legacy=1" reloadDocument>Legacy read example</Link></p></aside>
 <AcademicYearContextValue value={academic}><TimetableLayoutContextValue value={layoutValue}><ClassContextValue value={classValue}><TimetableSessionContextValue value={policy.noLayout?{...sessionValue,scope:null,recurringReady:false,roomAssignmentsReady:false}:sessionValue}>
 {path==='/settings/events'?<Events userId={ids.user}/>:path==='/settings/notifications'?<Notifications userId={ids.user} organisationId={ids.org}/>:<PersonalDraftSetup user={{id:ids.user,organisationId:ids.org}}>{page}</PersonalDraftSetup>}
 </TimetableSessionContextValue></ClassContextValue></TimetableLayoutContextValue></AcademicYearContextValue></>;
}
const router=createBrowserRouter(routes.map(path=>({path,element:<Preview/>})));
createRoot(document.getElementById('root')).render(<RouterProvider router={router}/>);
