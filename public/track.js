(() => {
 'use strict';
 const form=document.querySelector('#track-form'),message=document.querySelector('#track-message'),result=document.querySelector('#track-result'),button=document.querySelector('#track-submit'),stkButton=document.querySelector('#stk-submit'),stkHelp=document.querySelector('#stk-help'),paymentStatus=document.querySelector('#payment-status');
 const $=id=>document.getElementById(id);let currentOrder=null;
 async function loadOrder(order,email){
  result.hidden=true;message.classList.remove('error');
  if(!order||!email){message.textContent='Enter both your order number and checkout email.';return;}
  button.disabled=true;button.textContent='Checking…';message.textContent='Looking up your order securely…';
  try{
   const response=await fetch('/api/track?order='+encodeURIComponent(order)+'&email='+encodeURIComponent(email)+'&access='+encodeURIComponent(String($('access').value||'').trim()),{cache:'no-store'});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to find this order.');
   currentOrder={order:data.orderNumber,email,accessToken:String($('access').value||'').trim()};
   $('result-title').textContent='Order #'+data.orderNumber;
   $('r-platform').textContent=data.platform;$('r-service').textContent=data.service;
   $('r-amount').textContent='KSh '+Number(data.amount).toLocaleString('en-KE');
   $('r-date').textContent=new Date(data.createdAt).toLocaleString();
   const deliveryPanel=$('delivery-panel');
   if(data.paymentVerified&&data.paymentVerifiedAt){
    const paidAt=new Date(data.paymentVerifiedAt);
    const start=new Date(paidAt);start.setDate(start.getDate()+2);
    const end=new Date(paidAt);end.setDate(end.getDate()+3);
    const fmt=d=>d.toLocaleDateString('en-KE',{day:'numeric',month:'short',year:'numeric'});
    $('delivery-window').textContent=fmt(start)+' – '+fmt(end);
    deliveryPanel.hidden=false;
   }else{deliveryPanel.hidden=true;}

   $('r-status').textContent=data.status;$('r-status').className='status'+(data.status==='Completed'?' done':data.status==='Rejected'?' rejected':'');
   const paymentPanel=$('payment-panel');
   if(data.status==='Awaiting payment'&&!data.paymentVerified){
    $('payment-instructions').textContent='Your order is saved. Pay KSh '+Number(data.amount).toLocaleString('en-KE')+' securely using the M-Pesa prompt sent to your phone.';
    const cfg=await fetch('/api/payment-config',{cache:'no-store'}).then(r=>r.json()).catch(()=>({mpesaReady:false}));
    stkButton.hidden=!cfg.mpesaReady;
    stkButton.disabled=!cfg.mpesaReady||Boolean(data.mpesaPromptPending);
    stkButton.textContent=data.mpesaPromptPending?'M-Pesa prompt already sent':'1. Send M-Pesa prompt ↗';
    stkHelp.textContent=data.mpesaPromptPending?'A prompt has already been requested for this order. Check your phone, then use button 2 to refresh the payment status.':cfg.mpesaReady?'Tap button 1 to request an M-Pesa PIN prompt on the phone number you entered at checkout.':'Automatic M-Pesa is being configured. Please contact the business before making a manual payment.';
    paymentPanel.hidden=false;
   }else{
    paymentPanel.hidden=true;
   }
   result.hidden=false;
   if(!(data.status==='Awaiting payment'&&data.paymentCodeSubmitted)){
    if(data.status==='Awaiting approval')message.textContent='Your payment code has been submitted. Your order is awaiting admin payment verification and approval.';
    else if(data.status==='Payment received')message.textContent='Payment received successfully. Your service will be provided within 2–3 days after payment confirmation.';
    else if(data.status==='In progress')message.textContent='Your service is in progress. Delivery is expected within 2–3 days after payment confirmation.';
    else if(data.status==='Completed')message.textContent='Your service has been delivered. Thank you for choosing EFoot KING.';
    else if(data.status==='Rejected')message.textContent='This order was not accepted. Please contact the business for the next steps.';
    else if(data.status==='Awaiting review')message.textContent='Your order is awaiting review.';
    else message.textContent='Your order details are saved. Complete payment to finish checkout.';
   }
  }catch(error){message.textContent=error.message||'A network error occurred. Please try again.';message.classList.add('error');}
  finally{button.disabled=false;button.textContent='Find order details ↗';}
 }
 form.addEventListener('submit',event=>{event.preventDefault();loadOrder(String($('order').value).trim(),$('email').value.trim());});
 stkButton.addEventListener('click',async()=>{
  if(!currentOrder)return;
  stkButton.disabled=true;stkButton.textContent='Sending prompt…';stkHelp.textContent='Contacting Safaricom securely…';
  try{
   const response=await fetch('/api/orders/'+encodeURIComponent(currentOrder.order)+'/stk-push',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:currentOrder.email,accessToken:currentOrder.accessToken})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not send the M-Pesa prompt.');
   stkHelp.textContent=data.message||'Prompt sent. Check your phone and enter your M-Pesa PIN.';
   stkButton.textContent='M-Pesa prompt already sent';
   stkButton.disabled=true;
  }catch(error){stkHelp.textContent=error.message;stkHelp.classList.add('error');stkButton.disabled=false;stkButton.textContent='1. Send M-Pesa prompt again ↗';}
 });
 paymentStatus.addEventListener('click',async()=>{
  if(!currentOrder)return;
  paymentStatus.disabled=true;paymentStatus.textContent='Checking payment status…';
  await loadOrder(currentOrder.order,currentOrder.email);
  paymentStatus.disabled=false;paymentStatus.textContent='2. Check payment status ↻';
 });
 try{
  const params=new URLSearchParams(window.location.search);
  if(params.get('newOrder')==='1'){
   let pending=null;
   try{pending=JSON.parse(sessionStorage.getItem('robbySonPendingTrack')||'null');}catch(_){}
   params.delete('newOrder');window.history.replaceState({},'',window.location.pathname+(params.toString()?'?'+params.toString():''));
   if(pending?.orderId&&pending?.email){
    $('order').value=String(pending.orderId);
    $('email').value=String(pending.email);
    $('access').value=String(pending.trackingToken||'');
    try{sessionStorage.removeItem('robbySonPendingTrack');}catch(_){}
    loadOrder(pending.orderId,pending.email);
   }else message.textContent='Your order is ready. Enter the order number and checkout email to continue.';
  }
 }catch(_){message.textContent='Your order is ready. Enter the order number and checkout email to continue.';}
})();