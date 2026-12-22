(() => {
 'use strict';
 const form=document.querySelector('#track-form');
 const message=document.querySelector('#track-message');
 const result=document.querySelector('#track-result');
 const button=document.querySelector('#track-submit');
 const $=id=>document.getElementById(id);
 form.addEventListener('submit',async event=>{
  event.preventDefault();result.hidden=true;message.classList.remove('error');
  const order=String($('order').value).trim(),email=$('email').value.trim();
  if(!order||!email){message.textContent='Enter both your order number and checkout email.';return;}
  button.disabled=true;button.textContent='Checking…';message.textContent='Looking up your order securely…';
  try{
   const response=await fetch('/api/track?order='+encodeURIComponent(order)+'&email='+encodeURIComponent(email),{cache:'no-store'});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||'Unable to find this order.');
   $('result-title').textContent='Order #'+data.orderNumber;
   $('r-platform').textContent=data.platform;
   $('r-service').textContent=data.service;
   $('r-quantity').textContent=Number(data.quantity).toLocaleString('en-KE');
   $('r-amount').textContent='KSh '+Number(data.amount).toLocaleString('en-KE');
   $('r-date').textContent=data.createdAt;
   $('r-status').textContent=data.status;\n   $('r-delivery').textContent=data.deliveryEstimate||'Timing will be confirmed after payment verification.';
   $('r-status').className='status'+(data.status==='Completed'?' done':data.status==='Rejected'?' rejected':'');
   result.hidden=false;message.textContent='Your latest order status is shown below.';
  }catch(error){message.textContent=error.message||'A network error occurred. Please try again.';message.classList.add('error');}
  finally{button.disabled=false;button.textContent='Check order status ↗';}
 });
 // Automatically show the tracking result immediately after a successful checkout.
 try{
  const params=new URLSearchParams(window.location.search);
  if(params.get('newOrder')==='1'){
   const pending=JSON.parse(sessionStorage.getItem('robbySonPendingTrack')||'null');
   sessionStorage.removeItem('robbySonPendingTrack');
   params.delete('newOrder');
   const cleanUrl=window.location.pathname+(params.toString()?'?'+params.toString():'');
   window.history.replaceState({},'',cleanUrl);
   if(pending&&pending.orderId&&pending.email){
    $('order').value=String(pending.orderId);
    $('email').value=pending.email;
    form.requestSubmit();
   }else{
    message.textContent='Your order was submitted. Enter the order number and checkout email to view its status.';
   }
  }
 }catch(_){
  message.textContent='Your order was submitted. Enter the order number and checkout email to view its status.';
 }
})();