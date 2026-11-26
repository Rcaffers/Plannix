// Calendar arithmetic on literal server-supplied UK dates; never browser today.
export function addCalendarDays(value,days){const d=new Date(value+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
export function calendarMonday(value){const d=new Date(value+'T12:00:00Z');return addCalendarDays(value,-((d.getUTCDay()+6)%7));}
export function firstDraftDates(document,workspace,timeline){return workspace?.horizonStart&&!timeline?.firstEffective?{...document,effectiveFrom:workspace.horizonStart,anchorMonday:calendarMonday(workspace.horizonStart)}:document;}
export function minimumChangeDate(workspace,timeline){return [addCalendarDays(workspace.today,1),timeline?.lastEffective?addCalendarDays(timeline.lastEffective,1):''].sort().at(-1);}
export function minimumGoLiveDate(workspace,timeline){return [workspace.today,timeline.firstEffective,workspace.horizonStart].filter(Boolean).sort().at(-1);}
