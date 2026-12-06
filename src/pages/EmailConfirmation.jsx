import {Link,useSearchParams,useNavigate} from 'react-router-dom';
import {dispatchOpenLoginModal,dispatchOpenSignupModal} from '../utils/plannixEvents';
import './ResetPassword.css';
export default function EmailConfirmation({user,loading=false}){
 const navigate=useNavigate();const [query]=useSearchParams();const expired=query.get('status')==='expired';
 return <main className="reset-password-page"><div className="container"><div className="reset-password-inner"><section className="reset-password-card" aria-labelledby="email-confirmation-title">
 <p className="reset-password-kicker">Email confirmation</p>
 <h1 id="email-confirmation-title" className="reset-password-title">{expired?'This sign-in link has expired':'This link can no longer sign you in'}</h1>
 <p className="reset-password-lead">Your email may already be confirmed. You can log in to continue setting up your timetable.</p>
 {user?<><p className="reset-password-lead">You are already signed in. Continue with your current account.</p><div className="reset-password-actions"><button type="button" className="reset-password-primary" onClick={()=>navigate('/setup')}>Setup checklist</button><Link className="reset-password-secondary" to="/timetable">Timetable</Link></div></>:<><div className="reset-password-actions"><button type="button" className="reset-password-primary" disabled={loading} onClick={dispatchOpenLoginModal}>Log in to continue</button><button type="button" className="login-switch-link reset-password-secondary" disabled={loading} onClick={dispatchOpenSignupModal}>Request a fresh signup link</button></div><p className="reset-password-foot">If Plannix says your email is unconfirmed, use the signup form again with the same email to request a fresh confirmation link. Open the latest email promptly in the browser where you signed up.</p></>}
 </section></div></div></main>;
}
