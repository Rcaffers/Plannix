export const SETUP_STEPS = [
  { id: 'layout', title: 'Teaching day', to: '/settings', next: '/settings/academic-year',
    explanation: 'Choose and save your periods, school-day start, breaks, lunch and week cycle before creating an academic year.',
    example: 'For example, five 60-minute periods starting at 08:30.',
    save: 'Review your teaching day, then choose Save timetable layout.' },
  { id: 'year', title: 'Academic year', to: '/settings/academic-year', next: '/classes',
    explanation: 'After saving your teaching day, create your academic year and enter its dates.',
    example: 'For example, 2026–27 from September to July.',
    save: 'Choose Create academic year, enter a name, start date and end date, then choose Save academic year.' },
  { id: 'classes', title: 'Add your classes', to: '/classes', next: '/classes/input',
    explanation: 'List the classes you teach before placing them in the timetable.',
    example: 'For example, 9A Maths, three lessons each week.',
    save: 'Add a class name and frequency, then choose Save classes.' },
  { id: 'placements', title: 'Place your lessons', to: '/classes/input', next: '/timetable',
    explanation: 'Put your saved classes into the repeating timetable.',
    example: 'For example, place 9A Maths in Monday period 1.',
    save: 'Choose Edit classes if editing is paused. Select a class from the palette, then choose a lesson slot in the repeating grid. Changes save automatically. Choose Finish editing when you are done.' },
  { id: 'ai', title: 'Connect an AI provider', to: '/profile', next: '/setup', optional: true,
    explanation: 'Connect your own AI provider if you want help importing holidays.',
    save: 'Choose a provider and enter its API key in Profile, then save the connection. For security, re-enter the key if a save cannot be confirmed.' },
  { id: 'notifications', title: 'Set up notifications', to: '/settings/notifications', next: '/setup', optional: true,
    explanation: 'Choose whether to receive a morning summary on this device.',
    save: 'Review the delivery time and academic year, save preferences, then enable notifications on this device.' },
];

// Contextual page help is separate from setup checklist completion.
export const PAGE_GUIDES = [{ id: 'events', title: 'Manage your events', next: '/settings/events',
  explanation: 'Choose or create an academic year first. Events are personal, single-day entries and do not close teaching slots.',
  save: 'Choose Add event, enter the date, title and any times, location or notes, then choose Save event. Use Edit event to change a saved entry, or Delete event to remove it after confirmation. Cancel leaves the entry unchanged. Show events and Hide events expand or collapse the saved list. Export events downloads a copy for your calendar; later edits do not update that copy. Show weekend events in timetable controls weekend display in this browser.' }];

export function setupCompletion({ yearSaved, yearSelected = yearSaved, layoutSaved, classesLoaded, savedClasses,
  recurringReady, recurring, timetableUnsaved }) {
  return {
    year: Boolean(yearSaved),
    layout: Boolean(layoutSaved),
    classes: Boolean(yearSelected && classesLoaded && savedClasses?.length),
    placements: Boolean(yearSelected && layoutSaved && recurringReady && !timetableUnsaved
      && recurring?.some(week => week.sessions?.some(session => session.classId))),
  };
}

export function setupGuideKey(userId, stepId) {
  return `plannix-setup-guide:${userId}:${stepId}`;
}
