(() => {
 'use strict';
 const form=document.querySelector('#track-form'),message=document.querySelector('#track-message'),result=document.querySelector('#track-result'),button=document.querySelector('#track-submit');
 const $=id=>document.getElementById(id);let currentOrder=null;
 async function loadOrder(order,email){
  result.hidden=true;message.classList.remove('error');
  if(!order||!email){message.textContent='Enter both your order number and checkout email.';return;}
  button.disabled=true;button.textContent='Checking…';message.textContent='Looking up your request securely…';
  try{
   const response=await fetch('/api/track?order='+encodeURIComponent(order)+'&email='+encodeURIComponent(email),{cache:'no-store'});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to find this request.');
   currentOrder={order:data.orderNumber,email};
   $('result-title').textContent='Order #'+data.orderNumber;
   $('r-platform').textContent=data.platform;$('r-service').textContent=data.service;$('r-goal').textContent=data.goal||'Details submitted after payment';
   $('r-amount').textContent='KSh '+Number(data.amount).toLocaleString('en-KE');
   $('r-date').textContent=new Date(data.createdAt).toLocaleString();
   $('r-status').textContent=data.status;$('r-status').className='status'+(data.status==='Completed'?' done':data.status==='Rejected'?' rejected':'');
   const paymentPanel=$('payment-panel'),paymentForm=$('payment-form'),detailsForm=$('details-form');
   if(data.status==='Awaiting payment'&&!data.paymentVerified){
    $('payment-instructions').textContent=data.paymentNumber?'Pay the KSh 50 starter fee to Pochi la Biashara number '+data.paymentNumber+'. Then enter the M-Pesa transaction code below. We will check the payment manually.':'The KSh 50 starter fee is due. Contact the business to confirm Pochi payment details.';
    paymentForm.hidden=!data.paymentNumber;paymentPanel.hidden=false;detailsForm.hidden=true;
   }else{
    paymentPanel.hidden=true;paymentForm.hidden=true;
    detailsForm.hidden=!(data.paymentVerified&&!data.detailsComplete);
   }
   if(data.detailsComplete){detailsForm.hidden=true;}
   result.hidden=false;
   message.textContent=data.status==='Awaiting payment'?'Submit your KSh 50 payment code. The full order form unlocks after verification.':data.paymentVerified&&!data.detailsComplete?'Payment verified. Please complete the order details below.':'Your latest order status is shown below.';
  }catch(error){message.textContent=error.message||'A network error occurred. Please try again.';message.classList.add('error');}
  finally{button.disabled=false;button.textContent='Check order status ↗';}
 }
 form.addEventListener('submit',event=>{event.preventDefault();loadOrder(String($('order').value).trim(),$('email').value.trim());});
 $('payment-form').addEventListener('submit',async event=>{
  event.preventDefault();if(!currentOrder)return;const submit=$('payment-submit');submit.disabled=true;submit.textContent='Submitting…';
  try{
   const response=await fetch('/api/orders/'+encodeURIComponent(currentOrder.order)+'/payment-code',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:currentOrder.email,paymentCode:$('payment-code').value.trim()})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to submit payment code.');
   message.textContent=data.message||'Payment code submitted for manual verification.';$('payment-form').hidden=true;
  }catch(error){message.textContent=error.message;message.classList.add('error');}
  finally{submit.disabled=false;submit.textContent='Submit payment code';}
 });
 $('details-form').addEventListener('submit',async event=>{
  event.preventDefault();if(!currentOrder)return;const submit=$('details-submit');submit.disabled=true;submit.textContent='Submitting…';
  try{
   const payload={email:currentOrder.email,profile:$('profile-link').value.trim(),goal:$('order-goal').value.trim()};
   const response=await fetch('/api/orders/'+encodeURIComponent(currentOrder.order)+'/details',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to submit order details.');
   message.textContent=data.message||'Your order details have been submitted.';await loadOrder(currentOrder.order,currentOrder.email);
  }catch(error){message.textContent=error.message;message.classList.add('error');}
  finally{submit.disabled=false;submit.textContent='Submit full order details';}
 });
 try{
  const params=new URLSearchParams(window.location.search);
  if(params.get('newOrder')==='1'){
   const pending=JSON.parse(sessionStorage.getItem('robbySonPendingTrack')||'null');sessionStorage.removeItem('robbySonPendingTrack');
   params.delete('newOrder');window.history.replaceState({},'',window.location.pathname+(params.toString()?'?'+params.toString():''));
   if(pending?.orderId&&pending?.email){$('order').value=String(pending.orderId);$('email').value=pending.email;loadOrder(pending.orderId,pending.email);}
   else message.textContent='Your payment request is ready. Enter the order number and checkout email to continue.';
  }
 }catch(_){message.textContent='Your payment request is ready. Enter the order number and checkout email to continue.';}
})();