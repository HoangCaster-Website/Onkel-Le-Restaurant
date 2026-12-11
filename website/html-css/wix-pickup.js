const apiOrigin = 'https://www.wixapis.com';
const restaurantApp = '9a5d83fd-8570-482e-81ab-cfa88942ee60';

async function request(path, body, { token, method = 'POST' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = token;

  const response = await fetch(`${apiOrigin}${path}`, {
    method,
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const error = new Error('Wix request failed');
    error.code = detail.details?.applicationError?.code;
    throw error;
  }

  return response.json();
}

export function canOrderWith(config, dishes) {
  return Boolean(config?.clientId && config.operationId && config.menuId && dishes.size &&
    [...dishes.values()].every(dish => {
      const item = config.items?.[dish.id];
      return item?.itemId && item.sectionId &&
        dish.variants.every(variant => item.variants?.[variant.name]);
    }));
}

async function getPickupMethod(operationId, token) {
  const operationPath = `/restaurants-operations/v1/operations/${encodeURIComponent(operationId)}`;
  const { timeslotsPerFulfillmentType } = await request(
    `${operationPath}/first-available-time-slot-per-fulfillment-type`,
    undefined,
    { token, method: 'GET' },
  );
  const pickup = timeslotsPerFulfillmentType?.find(
    slot => slot.fulfilmentType === 'PICKUP' && slot.timeSlotStatus === 'AVAILABLE',
  )?.timeSlot;

  if (pickup?.orderSchedulingType === 'ASAP') return 'PICKUP|ASAP';

  const start = Date.parse(pickup?.startTime);
  const end = Date.parse(pickup?.endTime);
  if (pickup?.orderSchedulingType === 'PREORDER' && start > Date.now() && end >= start) {
    return `PICKUP|${start}|${end}`;
  }

  const error = new Error('Wix has no available pickup time');
  error.code = 'DELIVERY_METHOD_NOT_FOUND';
  throw error;
}

export async function createPickupCheckout(config, lines, callbacks) {
  const catalogItems = lines.map(({ dish, variant, quantity }) => {
    const item = config.items[dish.id];
    const options = {
      operationId: config.operationId,
      menuId: config.menuId,
      menuSectionId: item.sectionId,
    };
    if (variant) options.priceVariant = { id: item.variants[variant.name] };

    return {
      quantity,
      catalogReference: { catalogItemId: item.itemId, appId: restaurantApp, options },
    };
  });

  // Each attempt gets a fresh guest cart. A timeout or browser retry cannot append the same dishes twice.
  const { access_token: token } = await request('/oauth2/token', {
    clientId: config.clientId,
    grantType: 'anonymous',
  });
  if (!token) throw new Error('Wix visitor session missing');

  const deliveryCode = await getPickupMethod(config.operationId, token);
  const currentCartPath = '/ecom/v2/carts/current';
  const { cart } = await request(`${currentCartPath}/add-line-items`, { catalogItems }, { token });
  if (!cart?.id) throw new Error('Wix cart missing');

  await request(currentCartPath, {
    cart: { deliveryInfo: { address: { country: 'DE' } } },
  }, { token, method: 'PATCH' });

  await request(`${currentCartPath}/set-delivery-method`, {
    deliveryMethod: { code: deliveryCode },
  }, { token });

  const { redirectSession } = await request('/_api/redirects-api/v1/redirect-session', {
    ecomCheckout: { checkoutId: cart.id },
    callbacks,
  }, { token });

  const url = new URL(redirectSession?.fullUrl);
  const allowedHost = url.hostname === 'www.onkelle-restaurant.de' ||
    /(^|\.)(wix\.com|wixsite\.com|wixcheckout\.com)$/.test(url.hostname);
  if (url.protocol !== 'https:' || !allowedHost) throw new Error('Unexpected Wix checkout link');

  return url.href;
}
