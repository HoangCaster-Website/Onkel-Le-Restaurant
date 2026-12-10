const dateFormatter = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Berlin',
});

const today = dateFormatter.formatToParts(new Date());
const berlinDate = Object.fromEntries(today.map(({ type, value }) => [type, value]));
const earliestDate = `${berlinDate.year}-${berlinDate.month}-${berlinDate.day}`;
const summaryDateFormatter = new Intl.DateTimeFormat('de-DE', {
  weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

for (const field of document.querySelectorAll('.static-booking-date')) {
  const input = field.querySelector('input');
  const display = field.querySelector('.static-booking-date-value');

  input.min = earliestDate;
  if (!input.value) input.value = earliestDate;

  function showFormattedDate() {
    display.hidden = !input.value;
    display.textContent = input.value.split('-').reverse().join('.');
  }

  input.addEventListener('input', showFormattedDate);
  window.addEventListener('pageshow', showFormattedDate);
  showFormattedDate();
}

for (const form of document.querySelectorAll('form[data-reservation-page]')) {
  const date = form.elements.namedItem('date');
  const time = form.elements.namedItem('preference');
  const guests = form.elements.namedItem('guests');
  const submit = form.querySelector('[popovertarget="reservierung-hinweis"]');

  form.addEventListener('submit', event => {
    event.preventDefault();
    const destination = new URL(form.dataset.reservationPage, location.href);
    destination.search = new URLSearchParams({
      step: 'details', date: date.value, time: time.value, guests: guests.value,
    });
    location.assign(destination.href);
  });
  submit.type = 'submit';
  submit.removeAttribute('popovertarget');
  submit.removeAttribute('aria-haspopup');

  const details = document.getElementById('reservierung-details');
  if (!details) continue;

  const query = new URLSearchParams(location.search);
  const dateValue = query.get('date') || '';
  const parsedDate = new Date(`${dateValue}T00:00:00Z`);
  const timeValue = query.get('time');
  const guestValue = query.get('guests');
  const timeOption = [...time.options].find(option => option.value === timeValue);
  const guestOption = [...guests.options].find(option => option.value === guestValue);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateValue) && dateValue >= earliestDate &&
    Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === dateValue;
  if (!validDate || !timeOption || !guestOption) continue;

  date.value = dateValue;
  date.dispatchEvent(new Event('input'));
  time.value = timeValue;
  guests.value = guestValue;
  if (query.get('step') === 'details') showDetails(form, details, parsedDate, timeOption.label, guestOption.label);
}

function showDetails(selection, details, date, time, guests) {
  const formattedDate = `${summaryDateFormatter.format(date)}, ${time}`;
  document.getElementById('reservation-summary-date').textContent = formattedDate;
  document.getElementById('reservation-summary-guests').textContent = guests;

  const editUrl = new URL(location.href);
  editUrl.searchParams.delete('step');
  editUrl.hash = 'reservierung-auswahl';
  for (const link of details.querySelectorAll('[data-edit-reservation]')) link.href = editUrl.href;

  selection.hidden = true;
  details.hidden = false;
  document.getElementById('reservation-details-title').focus({ preventScroll: true });

  const contact = document.getElementById('reservation-contact');
  const message = document.getElementById('reservation-message');
  const text = document.getElementById('reservation-message-text');
  const email = document.getElementById('reservation-mail-link');
  const copyStatus = document.getElementById('reservation-message-status');
  contact.addEventListener('submit', event => {
    event.preventDefault();
    const fields = new FormData(contact);
    const value = name => fields.get(name).trim();
    text.value = [
      'Guten Tag,',
      '',
      'ich möchte für folgenden Termin einen Tisch anfragen:',
      `${formattedDate} Uhr · ${guests}`,
      'Onkel Le Restaurant, Pappelallee 19, 10437 Berlin',
      '',
      `Name: ${value('firstName')} ${value('lastName')}`,
      `Telefon: ${value('phone')}`,
      `E-Mail: ${value('email')}`,
      '',
      'Vielen Dank!',
    ].join('\n');
    email.href = `mailto:onkelle.restaurant@gmail.com?subject=${encodeURIComponent('Tischreservierung anfragen')}&body=${encodeURIComponent(text.value)}`;
    message.hidden = false;
    copyStatus.textContent = '';
    document.getElementById('reservation-message-title').focus();
  });

  contact.addEventListener('input', () => { message.hidden = true; });

  document.getElementById('reservation-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      copyStatus.textContent = 'Nachricht kopiert.';
    } catch {
      text.focus();
      text.select();
      copyStatus.textContent = 'Markierter Text kann manuell kopiert werden.';
    }
  });
}
