import DatedTimetable from '../components/DatedTimetable';

export default function Timetable({ userId, organisationId }) {
  return (
    <main>
      <section className="section content-section main-timetable-section" id="work">
        <DatedTimetable userId={userId} organisationId={organisationId}/>
      </section>
    </main>
  );
}
