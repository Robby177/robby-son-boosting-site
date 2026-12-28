(() => {
  'use strict';
  let token = '';
  let allOrders = [];
  let allCustomers = [];
  let latestOrderId = 0;
  let latestInstallId = 0;
  let pollHandle = null;
  const $ = selector => document.querySelector(selector);
  const login = $('#login');
  const dashboard = $('#dashboard');
  const loginMsg = $('#login-msg');
  const adminMsg = $('#admin-msg');
  const ordersBody = $('#orders');
  const emptyState = $('#empty-state');
  const statusOptions = ['Awaiting review', 'Awaiting payment', 'Awaiting approval', 'Pending payment', 'Payment received', 'In progress', 'Completed', 'Rejected'];

  function say(element, text, error = false) {
    element.textContent = text;
    element.classList.toggle('error', error);
  }
  function money(value) {
    return 'KSh ' + Number(value || 0).toLocaleString('en-KE');
  }
  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (token) headers['x-admin-token'] = token;
    let response;
    try {
      response = await fetch(url, { ...options, headers, cache: 'no-store' });
    } catch (_) {
      throw new Error('Network problem. Check your connection and try again.');
    }
    let data = {};
    try { data = await response.json(); } catch (_) { data = {}; }
    if (!response.ok) {
      if (response.status === 401 && token) expireSession();
      throw new Error(data.error || 'Request failed. Please try again.');
    }
    return data;
  }
  function stopPolling() {
    if (pollHandle) clearInterval(pollHandle);
    pollHandle = null;
  }
  function expireSession() {
    stopPolling();
    token = '';
    allOrders = [];
    allCustomers = [];
    dashboard.hidden = true;
    login.hidden = false;
    $('#password').value = '';
      $('#admin-code').value = '';
    say(loginMsg, 'Your session expired. Please sign in again.', true);
  }
  function statusClass(status) {
    return ({'Awaiting payment':'pending','Awaiting approval':'pending','Payment received':'paid','In progress':'progress','Completed':'done','Rejected':'rejected'})[status] || 'pending';
  }
  function cell(value) {
    const td = document.createElement('td');
    td.textContent = value == null || value === '' ? '—' : String(value);
    return td;
  }
  function updateSummary(data) {
    $('#stat-total').textContent = Number(data.total || 0).toLocaleString();
    $('#stat-pending').textContent = Number(data.pending || 0).toLocaleString();
    $('#stat-progress').textContent = Number(data.in_progress || 0).toLocaleString();
    $('#stat-completed').textContent = Number(data.completed || 0).toLocaleString();
    $('#stat-revenue').textContent = money(data.verified_revenue);
    $('#stat-today').textContent = money(data.today_revenue);
    $('#stat-month').textContent = money(data.month_revenue);
    $('#stat-flagged').textContent = Number(data.flagged || 0).toLocaleString();
    return Number(data.latest_order_id || 0);
  }
  function renderOrders() {
    const query = $('#search').value.trim().toLowerCase();
    const filtered = allOrders.filter(order =>
      [order.id,order.name,order.email,order.phone,order.platform,order.service,order.profile,order.payment_code,order.status,order.suspicious_reason]
        .some(value => String(value ?? '').toLowerCase().includes(query))
    );
    ordersBody.replaceChildren();
    $('#order-count').textContent = filtered.length + (filtered.length === 1 ? ' order' : ' orders') + (query ? ' found' : '');
    emptyState.hidden = filtered.length > 0;
    if (!filtered.length) {
      emptyState.querySelector('strong').textContent = allOrders.length ? 'No matching orders' : 'No orders yet';
      return;
    }
    filtered.forEach(order => {
      const row = document.createElement('tr');
      row.append(cell('#' + order.id));
      const customer = document.createElement('td');
      const name = document.createElement('strong');
      name.textContent = order.name || 'Customer';
      const email = document.createElement('small');
      email.textContent = (order.email || '') + (order.phone ? ' · M-Pesa: ' + order.phone : '');
      email.style.cssText = 'display:block;color:#9da8c2;margin-top:4px';
      customer.append(name,email);
      row.append(customer);
      row.append(cell(order.platform + ' / ' + order.service));
      const profileCell = document.createElement('td');
      const profileLink = document.createElement('a');
      profileLink.textContent = order.profile || (order.details_complete === false ? 'Awaiting customer details' : '—');
      profileLink.style.cssText = 'display:inline-block;max-width:180px;overflow:hidden;text-overflow:ellipsis;vertical-align:middle;color:#b8f36b';
      try {
        const profileUrl = new URL(order.profile);
        if (profileUrl.protocol === 'https:' || profileUrl.protocol === 'http:') {
          profileLink.href = profileUrl.href;
          profileLink.target = '_blank';
          profileLink.rel = 'noopener noreferrer';
        }
      } catch (_) {}
      if (order.profile) profileCell.append(profileLink); else profileCell.textContent = order.details_complete === false ? 'Awaiting customer details' : '—';
      row.append(profileCell);
      row.append(cell(order.request_details || (order.details_complete === false ? 'Awaiting payment verification' : '—')));
      const quoteCell=document.createElement('td');
      const quoteInput=document.createElement('input');
      quoteInput.type='number';quoteInput.min='0';quoteInput.max='10000000';quoteInput.step='1';quoteInput.value=Number(order.amount||0);quoteInput.setAttribute('aria-label','Quote amount in KSh for order '+order.id);quoteInput.style.cssText='width:110px;min-width:110px;margin:0;padding:7px';
      quoteCell.append(quoteInput);row.append(quoteCell);
      row.append(cell(order.payment_code));
      const reviewCell = document.createElement('td');
      if (Number(order.suspicious) === 1) {
        const flag = document.createElement('span');
        flag.className = 'flag-pill';
        flag.textContent = 'Review';
        flag.title = order.suspicious_reason || 'Manual review required';
        reviewCell.append(flag);
      } else {
        const clear = document.createElement('span');
        clear.className = 'verified-pill';
        clear.textContent = 'No flag';
        reviewCell.append(clear);
      }
      row.append(reviewCell);
      const statusCell = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = 'status-pill ' + statusClass(order.status);
      pill.textContent = order.status || 'Pending payment';
      statusCell.append(pill);
      row.append(statusCell);
      const actions = document.createElement('td');
      const verify = document.createElement('button');
      verify.type = 'button';
      verify.className = 'button primary';
      verify.textContent = Number(order.payment_verified) === 1 ? 'Payment verified & approved' : 'Manually verify & approve';
      verify.disabled = Number(order.payment_verified) === 1 || !order.payment_code;
      verify.title = !order.payment_code ? 'No M-Pesa transaction code supplied' : 'Check the exact payment in Pochi; this also approves the order';
      verify.addEventListener('click', async () => {
        if (verify.disabled) return;
        if (!window.confirm('Have you checked this exact M-Pesa transaction in Pochi and confirmed the amount? This will verify payment and approve the order.')) return;
        verify.disabled = true;
        verify.textContent = 'Verifying…';
        try {
          const result = await api('/api/admin/orders/' + encodeURIComponent(order.id) + '/verify-payment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmManualPayment:true})});
          verify.textContent = 'Payment verified & approved';
          say(adminMsg,result.message || ('Payment for order #' + order.id + ' verified and approved.'));
          try {
            await refreshData(false);
          } catch (refreshError) {
            say(adminMsg,'Payment was verified successfully, but the dashboard could not refresh. Tap Refresh dashboard to update the order list.',true);
          }
        } catch (error) {
          say(adminMsg,error.message,true);
          verify.disabled = false;
          verify.textContent = 'Verify payment & approve';
        }
      });
      const select = document.createElement('select');
      select.setAttribute('aria-label','Status for order ' + order.id);
      statusOptions.forEach(status => {
        const option = document.createElement('option');
        option.value = status;
        option.textContent = status;
        select.append(option);
      });
      select.value = statusOptions.includes(order.status) ? order.status : 'Pending payment';
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'button ghost';
      save.textContent = 'Save status';
      save.style.marginTop = '6px';
      save.addEventListener('click',async () => {
        save.disabled = true;
        save.textContent = 'Saving…';
        try {
          const requestedStatus=select.value;
          const saved=await api('/api/admin/orders/' + encodeURIComponent(order.id),{
            method:'PATCH',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({status:requestedStatus,amount:Number(quoteInput.value)})
          });
          if (!saved.ok || !saved.order || saved.order.status!==requestedStatus) {
            throw new Error('The server did not confirm that Order #' + order.id + ' was saved as ' + requestedStatus + '.');
          }
          await refreshData(false);
          const refreshed=allOrders.find(item=>Number(item.id)===Number(order.id));
          if (!refreshed || refreshed.status!==requestedStatus) {
            throw new Error('The server accepted the change, but the refreshed order still shows ' + (refreshed?.status || 'an unknown status') + '. Please refresh and contact support.');
          }
          say(adminMsg,saved.message || ('Order #' + order.id + ' saved as ' + requestedStatus + '.'));
        } catch (error) {
          say(adminMsg,error.message,true);
        } finally {
          save.disabled = false;
          save.textContent = 'Save status';
        }
      });
      actions.append(verify,document.createElement('br'),select,document.createElement('br'),save);
      row.append(actions);
      ordersBody.append(row);
    });
  }
  function renderCustomers() {
    const query = $('#customer-search').value.trim().toLowerCase();
    const filtered = allCustomers.filter(customer => [customer.name,customer.email].some(value => String(value || '').toLowerCase().includes(query)));
    const target = $('#customers');
    target.replaceChildren();
    $('#customer-count').textContent = filtered.length + (filtered.length === 1 ? ' customer' : ' customers');
    $('#customer-empty').hidden = filtered.length > 0;
    filtered.forEach(customer => {
      const card = document.createElement('article');
      card.className = 'customer';
      const name = document.createElement('strong');
      name.textContent = customer.name || 'Customer';
      const email = document.createElement('small');
      email.textContent = customer.email;
      const meta = document.createElement('div');
      meta.className = 'customer-meta';
      const count = document.createElement('span');
      count.textContent = Number(customer.orders || 0) + ' orders';
      const spend = document.createElement('span');
      spend.textContent = money(customer.verified_spend) + ' verified spend';
      const last = document.createElement('span');
      last.textContent = 'Last order: ' + (customer.last_order || '—');
      meta.append(count,spend,last);
      card.append(name,email,meta);
      target.append(card);
    });
  }
  function renderMaintenance(data) {
    const enabled = Boolean(data?.enabled);
    const status = $('#maintenance-status');
    const button = $('#maintenance-toggle');
    if (!status || !button) return;
    status.textContent = enabled
      ? 'MAINTENANCE IS ON — customers see the maintenance page. Admin access and payment callbacks remain available.'
      : 'WEBSITE IS LIVE — customers can browse and place orders.';
    status.style.borderColor = enabled ? '#ffbd69' : '#b8f36b55';
    button.textContent = enabled ? 'Turn maintenance OFF' : 'Turn maintenance ON';
    button.className = enabled ? 'button ghost' : 'button primary';
    button.disabled = false;
    button.dataset.enabled = String(enabled);
  }
  $('#maintenance-toggle').addEventListener('click', async () => {
    const button = $('#maintenance-toggle');
    const currentlyEnabled = button.dataset.enabled === 'true';
    const nextEnabled = !currentlyEnabled;
    if (nextEnabled && !window.confirm('Turn ON maintenance mode? Customers will temporarily be unable to use the website or place new orders. Your admin portal and existing M-Pesa callbacks will remain available.')) return;
    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      const result = await api('/api/admin/maintenance', {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({enabled: nextEnabled})
      });
      renderMaintenance({enabled: result.enabled});
      say($('#maintenance-message'), result.message || 'Maintenance setting saved.');
    } catch (error) {
      button.disabled = false;
      button.textContent = currentlyEnabled ? 'Turn maintenance OFF' : 'Turn maintenance ON';
      say($('#maintenance-message'), error.message, true);
    }
  });
  async function refreshData(showMessage = true) {
    if (showMessage) say(adminMsg,'Refreshing dashboard…');
    const [summary,orders,customers,installData,maintenance] = await Promise.all([
      api('/api/admin/summary'),
      api('/api/admin/orders?limit=300'),
      api('/api/admin/customers'),
      api('/api/admin/app-installs'),
      api('/api/admin/maintenance')
    ]);
    renderMaintenance(maintenance);
    if (!Array.isArray(orders) || !Array.isArray(customers) || !Array.isArray(installData.installs)) throw new Error('The server returned an unexpected dashboard response.');
    const currentLatest = updateSummary(summary);
    const newestInstall = installData.installs.reduce((max,item)=>Math.max(max,Number(item.id)||0),0);
    if (latestInstallId && newestInstall > latestInstallId) {
      const added = newestInstall - latestInstallId;
      $('#notification').textContent = 'New app installation: ' + added + (added === 1 ? ' successful install' : ' successful installs') + ' detected. Total installs: ' + installData.total + '.';
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification('EFoot KING: app installed',{body:added + ' new successful app installation(s). Total: ' + installData.total + '.'}); } catch (_) {}
      }
    }
    latestInstallId = Math.max(latestInstallId,newestInstall);
    if (latestOrderId && currentLatest > latestOrderId) {
      const added = currentLatest - latestOrderId;
      $('#notification').textContent = 'New order notification: ' + added + (added === 1 ? ' new order has' : ' new orders have') + ' arrived. Review the Orders tab.';
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification('EFoot KING: new order received',{body:added + ' new customer order(s) need review.'}); } catch (_) {}
      }
    }
    latestOrderId = Math.max(latestOrderId,currentLatest);
    allOrders = orders;
    allCustomers = customers;
    renderOrders();
    renderCustomers();
    if (showMessage) say(adminMsg,'Dashboard updated.');
  }
  function startPolling() {
    stopPolling();
    pollHandle = setInterval(() => refreshData(false).catch(error => say(adminMsg,error.message,true)),60000);
  }
  $('#login-form').addEventListener('submit',async event => {
    event.preventDefault();
    const button = $('#sign-in');
    button.disabled = true;
    button.textContent = 'Signing in…';
    say(loginMsg,'Checking admin access…');
    try {
      const result = await api('/api/admin/login',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({password:$('#password').value,code:$('#admin-code').value})
      });
      if (!result.token) throw new Error('Login response did not include a session token.');
      token = result.token;
      latestOrderId = 0;
      latestInstallId = 0;
      await refreshData(false);
      login.hidden = true;
      dashboard.hidden = false;
      $('#password').value = '';
      say(adminMsg,'Welcome back. Orders and customer records are up to date.');
      startPolling();
    } catch (error) {
      token = '';
      say(loginMsg,error.message,true);
    } finally {
      button.disabled = false;
      button.textContent = 'Sign in ↗';
    }
  });
  document.querySelectorAll('[data-copy-link]').forEach(button => {
    button.addEventListener('click',async () => {
      const field = document.getElementById(button.dataset.copyLink);
      const message = $('#links-message');
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(field.value);
        } else {
          field.focus();
          field.select();
          if (!document.execCommand('copy')) throw new Error('Copy was blocked by the browser.');
          field.setSelectionRange(0,0);
        }
        say(message,'Link copied. You can now paste and share it.');
      } catch (_) {
        field.focus();
        field.select();
        say(message,'Select and copy the link shown above.',true);
      }
    });
  });
  $('#refresh').addEventListener('click',() => refreshData(true).catch(error => say(adminMsg,error.message,true)));
  $('#search').addEventListener('input',renderOrders);
  $('#customer-search').addEventListener('input',renderCustomers);
  document.querySelectorAll('[data-tab]').forEach(button => {
    button.addEventListener('click',() => {
      const selected = button.dataset.tab;
      $('#orders-view').hidden = selected !== 'orders';
      $('#customers-view').hidden = selected !== 'customers';
      $('#settings-view').hidden = selected !== 'settings';
      document.querySelectorAll('[data-tab]').forEach(tab => tab.setAttribute('aria-pressed',String(tab === button)));
    });
  });
  $('#logout').addEventListener('click',async () => {
    const hadToken=Boolean(token);
    try {
      if(hadToken) await api('/api/admin/logout',{method:'POST'});
      say(loginMsg,'You have signed out. Your server session has been revoked.');
    } catch (_) {
      say(loginMsg,'Signed out on this device. Server-side revocation could not be confirmed.',true);
    } finally {
      stopPolling();
      token = '';
      allOrders = [];
      allCustomers = [];
      ordersBody.replaceChildren();
      $('#customers').replaceChildren();
      dashboard.hidden = true;
      login.hidden = false;
      $('#password').value = '';
      $('#search').value = '';
      $('#customer-search').value = '';
    }
  });
  if ('Notification' in window && Notification.permission === 'default') {
    // Browser notifications are optional; dashboard alerts work without permission.
    const notificationButton = document.createElement('button');
    notificationButton.type = 'button';
    notificationButton.className = 'button ghost';
    notificationButton.textContent = 'Enable browser alerts';
    notificationButton.addEventListener('click',async () => {
      const permission = await Notification.requestPermission();
      notificationButton.textContent = permission === 'granted' ? 'Browser alerts enabled' : 'Browser alerts not enabled';
      notificationButton.disabled = true;
    });
    $('#notification').after(notificationButton);
  }
})();