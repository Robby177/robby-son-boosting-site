(() => {
  'use strict';
  let token = '';
  let allOrders = [];
  const $ = (selector) => document.querySelector(selector);
  const login = $('#login');
  const dashboard = $('#dashboard');
  const loginMsg = $('#login-msg');
  const adminMsg = $('#admin-msg');
  const ordersBody = $('#orders');
  const emptyState = $('#empty-state');
  const statusOptions = ['Pending payment', 'Payment received', 'In progress', 'Completed', 'Rejected'];

  function message(element, text, isError = false) {
    element.textContent = text;
    element.classList.toggle('error', isError);
  }
  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (token) headers['x-admin-token'] = token;
    const response = await fetch(url, { ...options, headers });
    let data = {};
    try { data = await response.json(); } catch (_) { data = {}; }
    if (!response.ok) {
      if (response.status === 401 && token) expireSession();
      throw new Error(data.error || 'Request failed. Please try again.');
    }
    return data;
  }
  function expireSession() {
    token = '';
    allOrders = [];
    dashboard.hidden = true;
    login.hidden = false;
    $('#password').value = '';
    message(loginMsg, 'Your session expired. Please sign in again.', true);
  }
  function statusClass(status) {
    if (status === 'Payment received') return 'paid';
    if (status === 'In progress') return 'progress';
    if (status === 'Completed') return 'done';
    if (status === 'Rejected') return 'rejected';
    return 'pending';
  }
  function makeCell(value) {
    const td = document.createElement('td');
    td.textContent = value == null || value === '' ? '—' : String(value);
    return td;
  }
  function updateStats() {
    $('#stat-total').textContent = allOrders.length;
    $('#stat-pending').textContent = allOrders.filter(o => o.status === 'Pending payment').length;
    $('#stat-progress').textContent = allOrders.filter(o => o.status === 'In progress').length;
    $('#stat-completed').textContent = allOrders.filter(o => o.status === 'Completed').length;
  }
  function renderOrders() {
    const query = $('#search').value.trim().toLowerCase();
    const filtered = allOrders.filter(o => [o.id, o.name, o.email, o.platform, o.service, o.payment_code, o.status].some(v => String(v ?? '').toLowerCase().includes(query)));
    ordersBody.replaceChildren();
    $('#order-count').textContent = filtered.length + (filtered.length === 1 ? ' order' : ' orders') + (query ? ' found' : '');
    emptyState.hidden = filtered.length > 0;
    if (!filtered.length) {
      emptyState.querySelector('strong').textContent = allOrders.length ? 'No matching orders' : 'No orders yet';
      emptyState.lastChild.textContent = allOrders.length ? 'Try a different name, email, order number or payment code.' : 'New customer requests will appear here after they are submitted.';
      return;
    }
    filtered.forEach(order => {
      const row = document.createElement('tr');
      row.append(makeCell('#' + order.id));
      const customer = document.createElement('td');
      const name = document.createElement('strong');
      name.textContent = order.name;
      const email = document.createElement('small');
      email.textContent = order.email;
      email.style.cssText = 'display:block;color:#9da8c2;margin-top:4px';
      customer.append(name, email);
      row.append(customer);
      row.append(makeCell(order.platform + ' / ' + order.service));
      row.append(makeCell(Number(order.quantity).toLocaleString()));
      row.append(makeCell('KSh ' + Number(order.amount).toLocaleString()));
      row.append(makeCell(order.payment_code));
      const statusCell = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = 'status-pill ' + statusClass(order.status);
      pill.textContent = order.status;
      statusCell.append(pill);
      row.append(statusCell);
      const actionCell = document.createElement('td');
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Status for order ' + order.id);
      statusOptions.forEach(status => {
        const option = document.createElement('option');
        option.value = status;
        option.textContent = status;
        select.append(option);
      });
      select.value = statusOptions.includes(order.status) ? order.status : 'Pending payment';
      const save = document.createElement('button');
      save.className = 'button primary';
      save.type = 'button';
      save.textContent = 'Save';
      save.style.marginTop = '8px';
      save.addEventListener('click', async () => {
        save.disabled = true;
        save.textContent = 'Saving…';
        try {
          await api('/api/admin/orders/' + encodeURIComponent(order.id), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: select.value })
          });
          message(adminMsg, 'Order #' + order.id + ' updated.');
          await loadOrders(false);
        } catch (error) {
          message(adminMsg, error.message, true);
        } finally {
          save.disabled = false;
          save.textContent = 'Save';
        }
      });
      actionCell.append(select, save);
      row.append(actionCell);
      ordersBody.append(row);
    });
  }
  async function loadOrders(showLoading = true) {
    if (showLoading) message(adminMsg, 'Loading orders…');
    const orders = await api('/api/admin/orders');
    if (!Array.isArray(orders)) throw new Error('The server returned an unexpected order response.');
    allOrders = orders;
    updateStats();
    renderOrders();
    if (showLoading) message(adminMsg, 'Orders refreshed successfully.');
  }
  $('#login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#sign-in');
    button.disabled = true;
    button.textContent = 'Signing in…';
    message(loginMsg, 'Checking admin access…');
    try {
      const data = await api('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('#password').value })
      });
      if (!data.token) throw new Error('Login response did not include a session token.');
      token = data.token;
      await loadOrders(false);
      login.hidden = true;
      dashboard.hidden = false;
      $('#password').value = '';
      message(adminMsg, 'Welcome back. Your orders are up to date.');
    } catch (error) {
      token = '';
      message(loginMsg, error.message, true);
    } finally {
      button.disabled = false;
      button.textContent = 'Sign in ↗';
    }
  });
  $('#refresh').addEventListener('click', () => loadOrders(true).catch(error => message(adminMsg, error.message, true)));
  $('#search').addEventListener('input', renderOrders);
  $('#logout').addEventListener('click', () => {
    token = '';
    allOrders = [];
    ordersBody.replaceChildren();
    dashboard.hidden = true;
    login.hidden = false;
    $('#password').value = '';
    $('#search').value = '';
    updateStats();
    message(loginMsg, 'You have signed out.');
  });
})();