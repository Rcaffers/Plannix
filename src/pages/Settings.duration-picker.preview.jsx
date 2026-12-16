// Standalone synthetic fixture: shipped Settings and real layout provider; no production transport.
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {TimetableLayoutProvider,useTimetableLayout} from '../context/TimetableLayoutContext.jsx';
import Settings from './Settings.jsx';
import '../styles/base.css';
import '../styles/accessibility.css';
function Page(){const model=useTimetableLayout();window.durationModel=()=>({draft:model.draft,periods:model.periods,rowSegments:model.rowSegments,error:model.error,dirty:model.dirty});return <Settings userId="synthetic-duration-owner"/>;}
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/settings']}><aside style={{padding:"12px 24px",background:"#fff6df"}}>Local synthetic duration-picker preview. No production connection. Notifications off. <a href="/settings?fresh=1">First teaching day</a> · <a href="/settings">Existing durations</a> · <a href="/settings?year=1">Existing academic year</a></aside><TimetableLayoutProvider user={{id:'synthetic-duration-owner',organisationId:'synthetic-duration-organisation'}}><Page/></TimetableLayoutProvider></MemoryRouter>);
