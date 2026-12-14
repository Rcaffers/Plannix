// Standalone synthetic review entry: never imported by the application router.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import Reports from './Reports.jsx';
import BaselineReports from '__baseline_reports__';
import {monitorScope,monitorClass,monitorYear,monitorWeek,monitorLessons} from '../fixtures/activeMonitor.js';
import '../styles/base.css';
import '../styles/accessibility.css';
export function useAcademicYear(){return {selectedAcademicYearId:monitorYear.id,academicYear:monitorYear,isLoading:false,error:''};}
export function useClasses(){return {isLoaded:true,authoritativeEntries:[{id:monitorClass,name:'Year 9 English'}],revision:1,error:''};}
export function useTimetableLayout(){return {isPersisted:true,isLoading:false,timetableId:'layout',revision:1,periods:[],error:''};}
export function useTimetableSessions(){return {revision:1};}
export function fetchDatedTimetableSessions(){throw Error('No legacy reads permitted in dated fixture');}
export function fetchRecurringTimetableSessions(){throw Error('No legacy reads permitted in dated fixture');}
window.activeMonitorFixture={lessons:monitorLessons,reads:[],writes:0};
const baseline=new URLSearchParams(location.search).get('baseline')==='1';
const Component=baseline?BaselineReports:Reports;
const read=async(scope,path)=>{window.activeMonitorFixture.reads.push(path);const w=monitorWeek(new URLSearchParams(path.split('?')[1]).get('weekStartDate'));return baseline?{...w,lessons:w.lessons.filter(l=>!l.cancelled)}:w;};
const clock=()=>new Date('2026-12-09T12:00:00Z');
createRoot(document.getElementById('root')).render(<BrowserRouter><aside style={{padding:'12px 24px',background:'#fff6df'}}>Local synthetic report preview · No production connection or writes · Notifications off. Select Year 9 English. Use Show all lessons to include past active lessons. The fixture changes timetable on Wednesday 9 December.</aside><Component user={{id:monitorScope.userId,organisationId:monitorScope.organisationId}} clock={clock} readSchedule={read}/></BrowserRouter>);
