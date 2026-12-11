const wixApi = 'https://www.wixapis.com';
const visitorClient = 'b7e21970-bc53-4935-8fae-7b24879df562';
const locationId = '0455d483-5158-44eb-bb9b-6807732ea172';
const base = '/table-reservations/reservations/v1';
const reservations = `${base}/reservations`;
const berlinClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

async function request(path, { token, body, signal } = {}) {
  const headers = token ? { Authorization: token } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const timeout = AbortSignal.timeout(12_000);
  const response = await fetch(`${wixApi}${path}`, {
    method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error('Wix reservation request failed');
  return response.json();
}

export async function openWixReservations(signal) {
  const { access_token: token } = await request('/oauth2/token', {
    body: { clientId: visitorClient, grantType: 'anonymous' }, signal,
  });
  if (!token) throw new Error('Wix visitor session missing');

  const { reservationLocation } = await request(
    `/table-reservations/reservation-locations/v1/reservation-locations/${locationId}`, { token, signal },
  );
  const online = reservationLocation?.configuration?.onlineReservations;
  if (!online?.onlineReservationsEnabled) return null;
  const { min, max } = online.partySize ?? online.partiesSize ?? {};
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) {
    throw new Error('Wix party size settings missing');
  }

  return {
    minPartySize: min,
    maxPartySize: max,
    requiresApproval: online.approval?.mode === 'MANUAL',
    async slots(date, partySize, signal) {
      // The restaurant's service hours fit inside one UTC day. Wix limits a request to less than 24 hours.
      const { timeSlots } = await request(`${base}/scheduled-time-slots`, {
        token, signal,
        body: {
          reservationLocationId: locationId, partySize,
          timeRange: { startDate: `${date}T00:00:00Z`, endDate: `${date}T23:59:59Z` },
        },
      });
      const available = new Map();
      for (const slot of timeSlots ?? []) {
        const start = Date.parse(slot.startDate);
        if (slot.status !== 'AVAILABLE' || slot.paymentRequired || slot.cardGuaranteeRequired || !(start > Date.now())) continue;
        const parts = Object.fromEntries(berlinClock.formatToParts(start).map(({ type, value }) => [type, value]));
        if (`${parts.year}-${parts.month}-${parts.day}` !== date) continue;
        available.set(`${parts.hour}:${parts.minute}`, slot.startDate);
      }
      return available;
    },
    async hold(startDate, partySize) {
      const { reservation } = await request(`${reservations}/hold`, {
        token, body: { reservationDetails: { reservationLocationId: locationId, startDate, partySize } },
      });
      const expiresAt = Date.parse(reservation?.createdDate) + 10 * 60 * 1000;
      if (reservation?.status !== 'HELD' || !reservation.id || !reservation.revision || !(expiresAt > Date.now())) {
        throw new Error('Wix did not hold the reservation');
      }
      return { id: reservation.id, revision: reservation.revision, expiresAt };
    },
    async release(hold) {
      await request(`${reservations}/${encodeURIComponent(hold.id)}/cancel`, {
        token, body: { revision: hold.revision },
      });
    },
    async submit(hold, reservee) {
      const path = `${reservations}/${encodeURIComponent(hold.id)}`;
      try {
        const { reservation } = await request(`${path}/reserve`, {
          token, body: { reservee, revision: hold.revision },
        });
        return reservation.status;
      } catch (error) {
        // The response may have timed out after Wix saved the request. Check the same hold before allowing retry.
        const result = await request(path, { token }).catch(() => null);
        if (['REQUESTED', 'RESERVED'].includes(result?.reservation?.status)) return result.reservation.status;
        throw error;
      }
    },
  };
}
