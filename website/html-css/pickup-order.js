import { canOrderWith, createPickupCheckout } from './wix-pickup.js';

const currency = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const formatPrice = cents => currency.format(cents / 100);
const storageKey = 'onkel-le-pickup-cart';
const maxQuantity = 99;

async function readJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Ordering data unavailable');
  return response.json();
}

function restoreCart(dishes) {
  try {
    const rows = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
    const cart = new Map();
    for (const { id, variantName, quantity } of rows) {
      const dish = dishes.get(id);
      const variant = dish?.variants.find(option => option.name === variantName);
      if (dish?.available && (!dish.variants.length || variant) && Number.isInteger(quantity) &&
          quantity > 0 && quantity <= maxQuantity) {
        cart.set(JSON.stringify([id, variant?.name]), { dish, variant, quantity });
      }
    }
    return cart;
  } catch {
    return new Map();
  }
}

function setupOrdering(config, dishes) {
  const online = canOrderWith(config, dishes);
  const cart = restoreCart(dishes);
  const cards = new Map();
  const cartButton = document.createElement('button');
  cartButton.type = 'button';
  cartButton.className = 'pickup-cart-button';
  cartButton.setAttribute('popovertarget', 'pickup-cart');
  cartButton.setAttribute('aria-haspopup', 'dialog');

  const dialog = document.createElement('div');
  dialog.id = 'pickup-cart';
  dialog.className = 'site-dialog static-panel pickup-cart';
  dialog.setAttribute('popover', 'auto');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-labelledby', 'pickup-cart-title');
  dialog.innerHTML = `
    <button type="button" class="dialog-close icon-button" aria-label="Schließen"
      popovertarget="pickup-cart" popovertargetaction="hide">×</button>
    <div class="static-panel-content">
      <h2 id="pickup-cart-title">Warenkorb</h2>
      <p>Abholung · Pappelallee 19, 10437 Berlin</p>
      <ul class="pickup-cart-items"></ul>
      <p class="pickup-cart-empty" hidden>Ihr Warenkorb ist leer.</p>
      <p class="pickup-cart-total"><span>Zwischensumme</span><strong></strong></p>
      <p>${online ? 'Sie bezahlen bei der Abholung direkt im Restaurant.' : 'Online-Bestellungen sind derzeit nicht verfügbar. Sie können Ihre Auswahl telefonisch durchgeben.'}</p>
      <p class="pickup-cart-status" role="status"></p>
      <div class="dialog-actions">
        ${online ? '<button type="button" class="button primary pickup-checkout">Weiter zur Kasse</button>' : '<a href="tel:+493033898338" class="button secondary">Anrufen: +49 30 33898338</a>'}
        <a class="button secondary pickup-checkout-link" target="_top" hidden>Wix-Kasse öffnen</a>
      </div>
    </div>`;

  const status = dialog.querySelector('.pickup-cart-status');
  const list = dialog.querySelector('.pickup-cart-items');
  const checkoutButton = dialog.querySelector('.pickup-checkout');
  const checkoutLink = dialog.querySelector('.pickup-checkout-link');
  const announcement = document.createElement('span');
  announcement.className = 'pickup-cart-announcement';
  announcement.setAttribute('role', 'status');
  const navigationRow = document.querySelector('#restaurants-orders-navigation-root > div');
  navigationRow.append(cartButton);
  document.body.append(dialog, announcement);

  let loadingCheckout = false;

  function updateCart() {
    checkoutLink.hidden = true;
    checkoutLink.removeAttribute('href');
    status.textContent = '';
    try {
      const rows = [...cart.values()].map(({ dish, variant, quantity }) => ({
        id: dish.id, variantName: variant?.name, quantity,
      }));
      sessionStorage.setItem(storageKey, JSON.stringify(rows));
    } catch {
      // The current page still holds the cart when this browser blocks session storage.
    }
    renderCart();
  }

  function renderCart() {
    let totalItems = 0;
    const dishQuantities = new Map();
    for (const { dish, quantity } of cart.values()) {
      totalItems += quantity;
      dishQuantities.set(dish.id, (dishQuantities.get(dish.id) || 0) + quantity);
    }

    for (const [id, { dish, add, decrease, amount, controls }] of cards) {
      const quantity = dishQuantities.get(id) || 0;
      controls.classList.toggle('has-quantity', quantity > 0);
      decrease.hidden = amount.hidden = !quantity;
      amount.textContent = quantity;
      decrease.disabled = loadingCheckout;
      add.disabled = loadingCheckout || (!dish.variants.length && quantity >= maxQuantity);
    }

    cartButton.textContent = `Warenkorb (${totalItems})`;
    cartButton.hidden = !totalItems;
    dialog.querySelector('.pickup-cart-empty').hidden = Boolean(totalItems);
    if (checkoutButton) checkoutButton.disabled = loadingCheckout || !totalItems;

    let total = 0;
    const rows = [...cart].map(([key, { dish, variant, quantity }]) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = variant ? `${dish.name} · ${variant.name}` : dish.name;

      const stepper = document.createElement('div');
      stepper.className = 'pickup-quantity';
      const amount = document.createElement('span');
      amount.textContent = quantity;
      const decrease = quantityButton('−', 'Weniger', -1);
      const increase = quantityButton('+', 'Mehr', 1);
      increase.disabled = loadingCheckout || quantity >= maxQuantity;
      stepper.append(decrease, amount, increase);

      const price = document.createElement('span');
      const lineTotal = (variant?.price ?? dish.price) * quantity;
      price.textContent = formatPrice(lineTotal);
      total += lineTotal;
      row.append(label, stepper, price);
      return row;

      function quantityButton(symbol, name, delta) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = symbol;
        button.setAttribute('aria-label', `${name}: ${label.textContent}`);
        button.dataset.cartKey = key;
        button.dataset.delta = delta;
        button.disabled = loadingCheckout;
        return button;
      }
    });
    list.replaceChildren(...rows);
    dialog.querySelector('.pickup-cart-total strong').textContent = formatPrice(total);
  }

  function changeQuantity(dish, variant, delta) {
    const key = JSON.stringify([dish.id, variant?.name]);
    const quantity = (cart.get(key)?.quantity || 0) + delta;
    if (loadingCheckout) return;
    if (quantity > maxQuantity) {
      announcement.textContent = `Maximal ${maxQuantity} pro Gericht.`;
      return;
    }
    if (quantity > 0) cart.set(key, { dish, variant, quantity });
    else cart.delete(key);
    updateCart();
    const name = variant ? `${dish.name} · ${variant.name}` : dish.name;
    announcement.textContent = quantity > 0 ? `${name} im Warenkorb: ${quantity} Stück.` : `${name} aus dem Warenkorb entfernt.`;
  }

  list.addEventListener('click', event => {
    const button = event.target.closest('button[data-cart-key]');
    const line = button && cart.get(button.dataset.cartKey);
    if (!line || loadingCheckout) return;
    changeQuantity(line.dish, line.variant, Number(button.dataset.delta));
    const replacement = [...list.querySelectorAll('button')].find(element =>
      element.dataset.cartKey === button.dataset.cartKey && element.dataset.delta === button.dataset.delta);
    (replacement && !replacement.disabled ? replacement : dialog.querySelector('.dialog-close')).focus();
  });

  for (const dish of dishes.values()) {
    const panel = document.getElementById(`gericht-${dish.id}`);
    const actions = panel?.querySelector('.dialog-actions');
    if (!actions || !dish.available) continue;

    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'button primary';
    addButton.textContent = 'In den Warenkorb';
    actions.replaceChildren(addButton);

    const fieldset = panel.querySelector('fieldset');
    if (dish.variants.length && fieldset) {
      addButton.disabled = true;
      const legend = fieldset.querySelector('legend');
      const choices = dish.variants.map((variant, index) => {
        const label = document.createElement('label');
        label.className = 'option pickup-dish-option';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = `variant-${dish.id}`;
        input.value = index;
        const title = document.createElement('span');
        title.textContent = variant.name;
        const price = document.createElement('span');
        price.textContent = formatPrice(variant.price);
        label.append(input, title, price);
        return label;
      });
      fieldset.replaceChildren(legend || document.createElement('legend'), ...choices);
      fieldset.addEventListener('change', () => { addButton.disabled = false; });
    }

    addButton.addEventListener('click', () => {
      const selected = fieldset?.querySelector('input:checked');
      if (dish.variants.length && !selected) return;
      changeQuantity(dish, selected ? dish.variants[Number(selected.value)] : undefined, 1);
      panel.hidePopover();
    });
  }

  for (const add of document.querySelectorAll('[data-hook="add-to-cart-control__addButton"][popovertarget]')) {
    const dish = dishes.get(add.getAttribute('popovertarget').replace(/^gericht-/, ''));
    if (!dish?.available) continue;

    const controls = add.parentElement;
    const price = controls.closest('[data-hook="dish-item__root"]').querySelector('[data-hook="dish-item__price"]');
    if (price) price.textContent = formatPrice(dish.price);
    const decrease = document.createElement('button');
    decrease.type = 'button';
    decrease.textContent = '−';
    decrease.setAttribute('aria-label', `Weniger: ${dish.name}`);
    const amount = document.createElement('span');
    amount.setAttribute('aria-hidden', 'true');
    controls.classList.add('pickup-card-controls');
    controls.prepend(decrease, amount);
    cards.set(dish.id, { dish, add, decrease, amount, controls });

    if (dish.variants.length) {
      add.setAttribute('aria-label', `Optionen wählen: ${dish.name}`);
    } else {
      add.removeAttribute('aria-haspopup');
      add.setAttribute('aria-label', `Hinzufügen: ${dish.name}`);
      add.addEventListener('click', event => {
        event.preventDefault();
        changeQuantity(dish, undefined, 1);
      });
    }

    decrease.addEventListener('click', () => {
      const lines = [...cart.values()].filter(line => line.dish.id === dish.id);
      if (lines.length === 1) {
        changeQuantity(dish, lines[0].variant, -1);
        if (decrease.hidden) add.focus();
      } else if (lines.length > 1) {
        dialog.showPopover();
        const firstKey = JSON.stringify([dish.id, lines[0].variant?.name]);
        [...list.querySelectorAll('button[data-delta="-1"]')]
          .find(button => button.dataset.cartKey === firstKey)?.focus();
      }
    });
  }

  const pickup = document.getElementById('abholung-hinweis');
  if (pickup) {
    const viewCart = document.createElement('button');
    viewCart.type = 'button';
    viewCart.className = 'button';
    viewCart.textContent = 'Warenkorb anzeigen';
    viewCart.addEventListener('click', () => {
      pickup.hidePopover();
      dialog.showPopover();
    });
    pickup.querySelector('.dialog-actions').prepend(viewCart);
    if (online) {
      pickup.querySelector('p').textContent = 'Abholung im Onkel Le Restaurant, Pappelallee 19, 10437 Berlin. Die Bestellung wird so bald wie möglich für Sie vorbereitet.';
      const pickupTime = document.getElementById('dispatch-time-label');
      if (pickupTime) pickupTime.textContent = 'Abholzeit: so bald wie möglich';
    }
  }

  if (online) {
    const description = document.querySelector('[data-hook="header__description"]');
    const orderingStatus = document.getElementById('pickup-ordering-status');
    if (description) description.textContent = 'Wählen Sie Ihre Gerichte und bestellen Sie zur Abholung.';
    if (orderingStatus) orderingStatus.textContent = 'Online-Bestellungen werden angenommen';
  }

  checkoutButton?.addEventListener('click', async () => {
    if (loadingCheckout || !cart.size) return;
    loadingCheckout = true;
    renderCart();
    checkoutLink.hidden = true;
    status.textContent = 'Die Wix-Kasse wird vorbereitet …';

    try {
      const returnUrl = new URL(location.pathname, location.origin);
      const thankYouUrl = new URL(returnUrl);
      thankYouUrl.searchParams.set('wix-bestellung', 'fertig');
      const checkoutUrl = await createPickupCheckout(config, [...cart.values()], {
        postFlowUrl: returnUrl.href,
        thankYouPageUrl: thankYouUrl.href,
      });
      checkoutLink.href = checkoutUrl;
      checkoutLink.hidden = false;
      status.textContent = 'Die Wix-Kasse ist bereit.';
      checkoutLink.click();
    } catch (error) {
      status.textContent = error.code === 'DELIVERY_METHOD_NOT_FOUND'
        ? 'Derzeit ist keine sofortige Abholung möglich. Bitte versuchen Sie es später erneut.'
        : 'Die Wix-Kasse ist momentan nicht erreichbar. Ihr Warenkorb bleibt erhalten.';
    } finally {
      loadingCheckout = false;
      renderCart();
    }
  });

  const current = new URL(location.href);
  const orderId = current.searchParams.get('orderId');
  if (online && current.searchParams.get('wix-bestellung') === 'fertig' &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(orderId)) {
    cart.clear();
    current.searchParams.delete('wix-bestellung');
    current.searchParams.delete('orderId');
    history.replaceState(null, '', current);
    updateCart();
    const message = document.createElement('p');
    message.className = 'pickup-order-confirmation';
    message.setAttribute('role', 'status');
    message.textContent = 'Vielen Dank für Ihre Bestellung. Sie bezahlen bei der Abholung im Restaurant.';
    document.querySelector('[data-hook="dispatch-info__root"]')?.after(message);
  } else {
    renderCart();
  }
}

async function start() {
  const [config, sections] = await Promise.all([
    readJson(new URL('./wix-pickup-config.json', import.meta.url)).catch(() => null),
    readJson(new URL('../../catalog.json', import.meta.url)),
  ]);
  const dishes = new Map(sections.flatMap(section => section.items).map(dish => [dish.id, dish]));
  setupOrdering(config, dishes);
}

start().catch(error => console.warn('Cart unavailable:', error.message));
