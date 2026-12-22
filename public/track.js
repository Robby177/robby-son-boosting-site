(() => {
 'use strict';
 const form=document.querySelector('#track-form'),message=document.querySelector('#track-message'),result=document.querySelector('#track-result'),button=document.querySelector('#track-submit');
 const $=id=>document.getElementById(id);
 let currentOrder=null;
 async function loadOrder(order,email){
  result.hidden=true;message.classList.remove('error');
  if(!order||!email){message.textContent='Enter both your order number and checkout email.';return;}
  button.disabled=true;button.textContent='Checking…';message.textContent='Looking up your request securely…';
  try{
   const response=await fetch('/api/track?order='+encodeURIComponent(order)+'&email='+encodeURIComponent(email),{cache:'no-store'});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to find this request.');
   currentOrder={order:data.orderNumber,email};
   $('result-title').textContent='Request #'+data.orderNumber;
   $('r-platform').textContent=data.platform;$('r-service').textContent=data.service;$('r-goal').textContent=data.goal||'—';
   $('r-amount').textContent=data.quoted?'KSh '+Number(data.amount).toLocaleString('en-KE'):'Quote pending';
   $('r-date').textContent=new Date(data.createdAt).toLocaleString();
   $('r-status').textContent=data.status;
   $('r-status').className='status'+(data.status==='Completed'?' done':data.status==='Rejected'?' rejected':'');
   const paymentPanel=$('payment-panel');
   if(data.status==='Awaiting payment'&&data.quoted){
    $('payment-instructions').textContent=data.paymentNumber?'Your quote is KSh '+Number(data.amount).toLocaleString('en-KE')+'. Pay this amount to the Pochi la Biashara number '+data.paymentNumber+', then submit the M-Pesa transaction code below.':'Your quote is KSh '+Number(data.amount).toLocaleString('en-KE')+'. Contact the business to confirm payment details.';
    $('payment-form').hidden=!data.paymentNumber;
    paymentPanel.hidden=false;
   }else{paymentPanel.hidden=true;$('payment-form').hidden=true;}
   result.hidden=false;message.textContent='Your latest request status is shown below.';
  }catch(error){message.textContent=error.message||'A network error occurred. Please try again.';message.classList.add('error');}
  finally{button.disabled=false;button.textContent='Check order status ↗';}
 }
 form.addEventListener('submit',event=>{event.preventDefault();loadOrder(String($('order').value).trim(),$('email').value.trim());});
 $('payment-form').addEventListener('submit',async event=>{
  event.preventDefault();if(!currentOrder)return;
  const submit=$('payment-submit');submit.disabled=true;submit.textContent='Submitting…';
  try{
   const response=await fetch('/api/orders/'+encodeURIComponent(currentOrder.order)+'/payment-code',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:currentOrder.email,paymentCode:$('payment-code').value.trim()})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to submit payment code.');
   message.textContent=data.message||'Payment code submitted for manual verification.';$('payment-form').hidden=true;
  }catch(error){message.textContent=error.message;message.classList.add('error');}
  finally{submit.disabled=false;submit.textContent='Submit payment code';}
 });
 try{
  const params=new URLSearchParams(window.location.search);
  if(params.get('newOrder')==='1'){
   const pending=JSON.parse(sessionStorage.getItem('robbySonPendingTrack')||'null');sessionStorage.removeItem('robbySonPendingTrack');
   params.delete('newOrder');window.history.replaceState({},'',window.location.pathname+(params.toString()?'?'+params.toString():''));
   if(pending?.orderId&&pending?.email){$('order').value=String(pending.orderId);$('email').value=pending.email;loadOrder(pending.orderId,pending.email);}
   else message.textContent='Your request was submitted. Enter the request number and checkout email to track it.';
  }
 }catch(_){message.textContent='Your request was submitted. Enter the request number and checkout email to track it.';}
})();