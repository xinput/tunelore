export function getEventTitle(event) {
  return event.is_festival
    ? event.festival_name
    : (event.event_name || event.artist_name)
}
