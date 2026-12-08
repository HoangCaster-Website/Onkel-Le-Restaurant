const dateFormatter = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Berlin',
});

const today = dateFormatter.formatToParts(new Date());
const berlinDate = Object.fromEntries(today.map(({ type, value }) => [type, value]));

for (const field of document.querySelectorAll('.static-booking-date')) {
  const input = field.querySelector('input');
  const display = field.querySelector('.static-booking-date-value');

  if (!input.value) {
    input.value = `${berlinDate.year}-${berlinDate.month}-${berlinDate.day}`;
  }

  function showFormattedDate() {
    display.hidden = !input.value;
    display.textContent = input.value.split('-').reverse().join('.');
  }

  input.addEventListener('input', showFormattedDate);
  window.addEventListener('pageshow', showFormattedDate);
  showFormattedDate();
}
