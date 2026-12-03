import {Link,useLocation} from 'react-router-dom';
import SettingsSubnav from './SettingsSubnav';
import LoadingSpinner from './LoadingSpinner';
import '../pages/Settings.css';
import '../pages/Classes.css';
import './SettingsPageLoading.css';

// Use the destination's existing heading, container and navigation while its
// scoped reads resolve. Never substitute another Settings page's form.
export default function SettingsPageLoading({loading=true,error='',onRetry,children}) {
 const {pathname}=useLocation();
 const classes=pathname==='/classes'||pathname==='/classes/input';
 const title=pathname==='/classes/input'?'Input classes':pathname==='/classes'?'Classes':pathname==='/settings/academic-year'?'Academic year':pathname==='/settings/events'?'Events':pathname==='/settings/notifications'?'Notifications':pathname==='/setup'?'Setup checklist':'Settings';
 const prefix=classes?'classes':'settings';
 return <main className={`${prefix}-page${pathname==='/settings/academic-year'?' academic-year-page':''}`}>
  <div className={`container ${prefix}-inner${classes?'':' settings-inner--wide'}`}>
   <p className={`${prefix}-breadcrumb`}><Link to="/">Home</Link><span aria-hidden> / </span>{pathname==='/settings'?'Settings':<><Link to="/settings">Settings</Link><span aria-hidden> / </span>{title}</>}</p>
   <h1 className={`${prefix}-title`}>{title}</h1>
   <SettingsSubnav/>
   <div className="settings-content-loading" aria-busy={loading} aria-label={`${title} content`}>
    {loading&&<LoadingSpinner key={pathname} label={`Loading ${title==='Settings'?'timetable settings':title.toLowerCase()}…`}/>}
    {children}
    {error&&<p role="alert" className="settings-hint settings-hint--error">{error}</p>}
    {onRetry&&!loading&&<><button type="button" className="settings-save" onClick={onRetry}>Try again</button> <Link to="/settings/academic-year">Academic year</Link></>}
   </div>
  </div>
 </main>;
}
