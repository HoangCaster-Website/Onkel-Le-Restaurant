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
const largePartyValue = '51'; // The last option represents any group over 50.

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
  const details = document.getElementById('reservierung-details');
  if (details || !('IntersectionObserver' in window)) {
    initializeReservation(form, details);
  } else {
    let started = false;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) start();
    }, { rootMargin: '200px' });
    const start = () => {
      if (started) return;
      started = true;
      observer.disconnect();
      form.removeEventListener('focusin', start);
      initializeReservation(form, null);
    };
    form.addEventListener('focusin', start);
    observer.observe(form);
  }
}

async function initializeReservation(form, details) {
  const submit = form.querySelector('[popovertarget="reservierung-hinweis"]');
  const { date, preference, guests } = form.elements;
  if (details) {
    const query = new URLSearchParams(location.search);
    if (parseReservationDate(query.get('date') ?? '')) date.value = query.get('date');
    if ([...guests.options].some(option => option.value === query.get('guests'))) guests.value = query.get('guests');
    if ([...preference.options].some(option => option.value === query.get('time'))) preference.value = query.get('time');
    date.dispatchEvent(new Event('input'));
  }
  submit.disabled = true;
  const status = document.createElement('p');
  status.className = 'reservation-selection-status';
  status.setAttribute('role', 'status');
  status.textContent = 'Online-Verfügbarkeit wird geprüft …';
  form.append(status);
  const booking = await import('./wix-reservations.js')
    .then(({ openWixReservations }) => openWixReservations(AbortSignal.timeout(5_500)))
    .catch(() => {
      status.textContent = 'Online-Verfügbarkeit ist vorübergehend nicht erreichbar. Eine Anfrage per E-Mail ist möglich.';
      return null;
    });

  if (booking) {
    setupLiveSelection(form, details, submit, status, booking);
  } else {
    if (status.textContent === 'Online-Verfügbarkeit wird geprüft …') status.hidden = true;
    initializeEmailReservation(form, details, submit);
  }
}

function initializeEmailReservation(form, details, submit) {
  const date = form.elements.namedItem('date');
  const time = form.elements.namedItem('preference');
  const guests = form.elements.namedItem('guests');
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

  if (details) {
    const query = new URLSearchParams(location.search);
    const dateValue = query.get('date') || '';
    const parsedDate = parseReservationDate(dateValue);
    const timeOption = times.find(option => option.value === query.get('time'));
    const guestOption = [...guests.options].find(option => option.value && option.value === query.get('guests'));
    if (parsedDate && timeOption && guestOption && date.value === dateValue &&
        time.value === timeOption.value && guests.value === guestOption.value) {
      date.dispatchEvent(new Event('input'));
      if (!timeOption.disabled && ['details', 'hold'].includes(query.get('step'))) {
        showDetails(form, details, parsedDate, timeOption.label, guestOption.label);
      }
      return;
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

async function setupLiveSelection(form, details, submit, status, booking) {
  const date = form.elements.namedItem('date');
  const time = form.elements.namedItem('preference');
  const guests = form.elements.namedItem('guests');
  const slotPicker = form.querySelector('[data-reservation-slots]');
  const query = new URLSearchParams(details ? location.search : '');
  const initialTime = query.get('time');
  const holdRequested = query.get('step') === 'hold';
  if (query.has('step')) {
    const selectionUrl = new URL(location.href);
    selectionUrl.searchParams.delete('step');
    history.replaceState(null, '', selectionUrl);
  }
  submit.type = 'submit';
  submit.removeAttribute('popovertarget');
  submit.removeAttribute('aria-haspopup');
  if (booking.requiresApproval) submit.textContent = 'Weiter zur Anfrage';
  for (const option of guests.options) {
    option.disabled = Number(option.value) < booking.minPartySize;
  }
  if (guests.selectedOptions[0]?.disabled) {
    guests.value = [...guests.options].find(option => !option.disabled)?.value ?? '';
  }

  let available = new Map();
  let lookup;
  let holding = false;
  let hold;
  let holdKey;
  let heldSelection;
  if (slotPicker) {
    slotPicker.querySelector('legend').textContent = booking.requiresApproval
      ? 'Bitte wählen Sie Ihre gewünschte Uhrzeit:' : 'Bitte ein verfügbares Zeitfenster wählen:';
    slotPicker.querySelector('.reservation-slots-empty').textContent =
      'Für diesen Tag werden keine Uhrzeiten angeboten. Bitte wählen Sie ein anderes Datum.';
    slotPicker.addEventListener('change', event => {
      if (event.target.name === 'reservation-slot') time.value = event.target.value;
    });
  }

  function announce(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function updateGrid() {
    if (slotPicker) renderTimeSlots(slotPicker, [...time.options].filter(option => option.value), time.value);
  }

  async function refreshTimes(preferred = time.value) {
    lookup?.abort();
    const current = new AbortController();
    lookup = current;
    available = new Map();
    time.replaceChildren(new Option('Uhrzeit wählen', ''));
    time.disabled = submit.disabled = true;
    if (slotPicker) slotPicker.hidden = true;
    if (!parseReservationDate(date.value) || !guests.value) {
      announce('Bitte wählen Sie ein gültiges Datum und die Personenanzahl.');
      return;
    }
    const partySize = Number(guests.value);
    if (guests.value === largePartyValue || partySize > booking.maxPartySize) {
      const phone = document.createElement('a');
      phone.href = 'tel:+493033898338';
      phone.textContent = '030 33898338';
      const email = document.createElement('a');
      email.href = 'mailto:onkelle.restaurant@gmail.com?subject=Tischanfrage%20f%C3%BCr%20eine%20gro%C3%9Fe%20Gruppe';
      email.textContent = 'onkelle.restaurant@gmail.com';
      announce('Bitte fragen Sie größere Gruppen direkt beim Restaurant an: ');
      status.append(phone, ' oder ', email, '.');
      return;
    }
    announce('Verfügbare Uhrzeiten werden geladen …');
    try {
      const slots = await booking.slots(date.value, partySize, current.signal);
      if (current.signal.aborted) return;
      if (hold?.expiresAt > Date.now() && heldSelection.date === date.value && heldSelection.guests === guests.value) {
        slots.set(heldSelection.time, heldSelection.start);
      }
      available = slots;
      for (const label of [...slots.keys()].sort()) time.add(new Option(label, label));
      time.value = slots.has(preferred) ? preferred : time.options[1]?.value ?? '';
      time.disabled = submit.disabled = !time.value;
      updateGrid();
      announce(!slots.size && !slotPicker ? 'Für dieses Datum werden keine Uhrzeiten angeboten.' : '');
    } catch {
      if (!current.signal.aborted) announce('Freie Zeiten konnten nicht geladen werden. Bitte wählen Sie das Datum erneut oder rufen Sie uns an.');
    }
  }

  async function begin() {
    const chosenTime = time.value;
    const start = available.get(chosenTime);
    if (!start || holding) return;

    const destination = new URL(form.dataset.reservationPage, location.href);
    destination.search = new URLSearchParams({ date: date.value, time: chosenTime, guests: guests.value });
    if (!details) {
      destination.searchParams.set('step', 'hold');
      location.assign(destination.href);
      return;
    }

    holding = true;
    for (const field of [date, time, guests, submit]) field.disabled = true;
    announce(booking.requiresApproval ? 'Ihre Anfrage wird vorbereitet …' : 'Der Tisch wird für Sie gehalten …');
    const key = start + '/' + guests.value;
    try {
      if (hold && holdKey !== key && hold.expiresAt > Date.now()) {
        await booking.release(hold).catch(() => {});
        hold = null;
      }
      if (!hold || hold.expiresAt <= Date.now()) {
        hold = await booking.hold(start, Number(guests.value));
        holdKey = key;
        heldSelection = { date: date.value, guests: guests.value, time: chosenTime, start };
      }
      history.replaceState(null, '', destination);
      showOnlineDetails(form, details, parseReservationDate(date.value), chosenTime,
        guests.selectedOptions[0].label, hold, booking, result => {
          if (result) hold = null;
          form.hidden = false;
          details.hidden = true;
          date.focus();
          refreshTimes(chosenTime);
        });
      announce('');
    } catch {
      await refreshTimes(chosenTime);
      announce('Die Auswahl konnte nicht gespeichert werden. Bitte wählen Sie eine andere Uhrzeit oder rufen Sie uns an.');
    } finally {
      holding = false;
      for (const field of [date, guests]) field.disabled = false;
      time.disabled = submit.disabled = !time.value;
    }
  }

  date.addEventListener('input', () => refreshTimes());
  guests.addEventListener('change', () => refreshTimes());
  time.addEventListener('change', updateGrid);
  form.addEventListener('submit', event => {
    event.preventDefault();
    begin();
  });
  await refreshTimes(time.value);
  if (holdRequested && time.value && time.value === initialTime && date.value === query.get('date') &&
      guests.value === query.get('guests')) await begin();
  else if (holdRequested && available.size) announce('Bitte bestätigen Sie das gewünschte freie Zeitfenster erneut.');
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

function revealDetails(selection, details, date, time, guests) {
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
  return formattedDate;
}

function showOnlineDetails(selection, details, date, time, guests, hold, booking, editSelection) {
  revealDetails(selection, details, date, time, guests);
  document.getElementById('reservation-details-title').scrollIntoView({ block: 'nearest' });
  const note = details.querySelector('.reservation-summary-note');
  const contact = document.getElementById('reservation-contact');
  const fieldsGroup = contact.querySelector('fieldset');
  const button = contact.querySelector('button[type="submit"]');
  const phone = contact.elements.namedItem('phone');
  const status = document.getElementById('reservation-submit-status');
  const success = document.getElementById('reservation-success');
  const title = document.getElementById('reservation-success-title');
  const text = document.getElementById('reservation-success-text');
  const listeners = new AbortController();
  const { signal } = listeners;
  let sending = false;
  let completed = false;

  contact.hidden = false;
  success.hidden = true;
  note.hidden = false;
  status.hidden = true;
  button.textContent = 'Reservierungsanfrage senden';

  function setStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function updateTimer() {
    const seconds = Math.max(0, Math.ceil((hold.expiresAt - Date.now()) / 1000));
    button.disabled = sending || !seconds;
    if (seconds) {
      const timer = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
      note.textContent = booking.requiresApproval
        ? `Sie können Ihre Anfrage noch ${timer} Minuten lang absenden.`
        : `Wir halten Ihren Tisch noch ${timer} Minuten.`;
    } else {
      note.textContent = 'Die Haltezeit ist abgelaufen. Bitte wählen Sie erneut ein freies Zeitfenster.';
      clearInterval(interval);
    }
  }

  const interval = setInterval(updateTimer, 1000);
  updateTimer();
  phone.addEventListener('input', () => phone.setCustomValidity(''), { signal });
  for (const link of details.querySelectorAll('[data-edit-reservation]')) {
    link.addEventListener('click', event => {
      event.preventDefault();
      if (sending) return;
      clearInterval(interval);
      listeners.abort();
      editSelection(completed);
    }, { signal });
  }

  contact.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending || Date.now() >= hold.expiresAt) return;
    const fields = new FormData(contact);
    const value = name => fields.get(name).trim();
    const number = normalizeReservationPhone(value('phone'));
    if (!number) {
      phone.setCustomValidity('Bitte geben Sie eine gültige Telefonnummer mit Vorwahl ein.');
      phone.reportValidity();
      return;
    }
    sending = true;
    fieldsGroup.disabled = true;
    updateTimer();
    setStatus('Ihre Anfrage wird gesendet …');
    try {
      const result = await booking.submit(hold, {
        firstName: value('firstName'), lastName: value('lastName'), phone: number, email: value('email'),
      });
      if (result !== 'REQUESTED' && result !== 'RESERVED') throw new Error('Unconfirmed reservation');
      clearInterval(interval);
      completed = true;
      contact.reset();
      contact.hidden = true;
      note.hidden = true;
      setStatus('');
      title.textContent = result === 'RESERVED' ? 'Ihre Reservierung ist bestätigt' : 'Ihre Reservierungsanfrage ist eingegangen';
      text.textContent = result === 'RESERVED'
        ? 'Wir freuen uns auf Ihren Besuch im Onkel Le Restaurant.'
        : 'Das Restaurant prüft Ihre Anfrage und bestätigt sie per E-Mail.';
      success.hidden = false;
      title.focus();
    } catch {
      setStatus('Die Bestätigung konnte nicht abgerufen werden. Versuchen Sie es erneut oder rufen Sie uns an.');
    } finally {
      sending = false;
      fieldsGroup.disabled = false;
      if (!completed) updateTimer();
    }
  }, { signal });
}

function normalizeReservationPhone(phone) {
  let number = phone.replace(/^\+49\s*\(0\)/, '+49').replace(/[\s()./-]/g, '');
  if (number.startsWith('00')) number = '+' + number.slice(2);
  else if (number.startsWith('0')) number = '+49' + number.slice(1);
  return /^\+[1-9]\d{6,14}$/.test(number) ? number : '';
}

function showDetails(selection, details, date, time, guests) {
  const formattedDate = revealDetails(selection, details, date, time, guests);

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
