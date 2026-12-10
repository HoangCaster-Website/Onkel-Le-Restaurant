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
const restaurantClock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin',
});
const visibleSlotCount = 15;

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
  const slotPicker = form.querySelector('[data-reservation-slots]');
  const times = [...time.options].filter(option => option.value);
  const timePrompt = time.querySelector('option[value=""]');

  function refreshTimes() {
    const day = parseReservationDate(date.value);
    const weekend = day && (day.getUTCDay() === 0 || day.getUTCDay() === 6);
    const timeNow = date.value === earliestDate ? restaurantClock.format(new Date()) : '';
    for (const option of times) {
      option.disabled = !day || (weekend && option.value < '12:00') || option.value <= timeNow;
    }
    const available = times.filter(option => !option.disabled);
    if (!available.some(option => option.value === time.value)) time.value = available[0]?.value || '';
    if (timePrompt) timePrompt.textContent = available.length || !day ? 'Uhrzeit wählen' : 'Keine Uhrzeiten';
    submit.disabled = !time.value;
    if (slotPicker) renderTimeSlots(slotPicker, available, time.value);
  }

  date.addEventListener('input', refreshTimes);
  time.addEventListener('change', refreshTimes);
  slotPicker?.addEventListener('change', event => {
    if (event.target.name === 'reservation-slot') time.value = event.target.value;
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const selectedTime = time.value;
    refreshTimes();
    if (!time.value || time.value !== selectedTime) return;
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
  if (details) {
    const query = new URLSearchParams(location.search);
    const dateValue = query.get('date') || '';
    const parsedDate = parseReservationDate(dateValue);
    const timeOption = times.find(option => option.value === query.get('time'));
    const guestOption = [...guests.options].find(option => option.value && option.value === query.get('guests'));
    if (parsedDate && timeOption && guestOption) {
      date.value = dateValue;
      time.value = timeOption.value;
      guests.value = guestOption.value;
      date.dispatchEvent(new Event('input'));
      if (!timeOption.disabled && query.get('step') === 'details') {
        showDetails(form, details, parsedDate, timeOption.label, guestOption.label);
      }
      continue;
    }
  }
  refreshTimes();
  if (!time.value && date.value === earliestDate) {
    const tomorrow = parseReservationDate(earliestDate);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    date.value = tomorrow.toISOString().slice(0, 10);
    date.dispatchEvent(new Event('input'));
  }
}

function parseReservationDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < earliestDate) return null;
  const day = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value ? day : null;
}

function renderTimeSlots(picker, available, selected) {
  const selectedIndex = available.findIndex(option => option.value === selected);
  const firstCenteredSlot = Math.max(0, selectedIndex - Math.floor(visibleSlotCount / 2));
  const start = Math.min(firstCenteredSlot, Math.max(0, available.length - visibleSlotCount));
  const slots = available.slice(start, start + visibleSlotCount).map(option => {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'reservation-slot';
    radio.value = option.value;
    radio.checked = option.value === selected;
    const text = document.createElement('span');
    text.textContent = option.label;
    label.append(radio, text);
    return label;
  });

  picker.querySelector('.reservation-slot-grid').replaceChildren(...slots);
  picker.querySelector('.reservation-slots-empty').hidden = Boolean(slots.length);
  picker.hidden = false;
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
