
    const socket=io(),$=id=>document.getElementById(id);    let players=[],hostAuthenticated=false,pendingCreate=null,shakePassword='',lastMoney=0,goHomeAfterReset=false;
    for(let i=0;i<24;i++){const o=document.createElement('i');o.className='orb';o.style.left=Math.random()*100+'%';o.style.animationDuration=(5+Math.random()*8)+'s';o.style.animationDelay=(-Math.random()*10)+'s';$('world').appendChild(o)}
    function screen(id){document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));$(id).classList.add('active')}
    function auth(){if(shakePassword)socket.emit('host:auth',shakePassword)}socket.on('connect',auth);
    socket.on('host:authSuccess',()=>{hostAuthenticated=true;if(pendingCreate){socket.emit('shake:createRoom',{duration:pendingCreate});pendingCreate=null}});
    socket.on('host:authError',({message})=>alert(message||'РџРѕРјРёР»РєР° Р°РІС‚РѕСЂРёР·Р°С†С–С—'));
    window.addEventListener('message',e=>{if(e.data&&e.data.type==='shake:auth'){shakePassword=e.data.password||'';auth()}});
    function hostMessage(type){if(window.parent!==window)window.parent.postMessage(type,'*');else if(type==='tunnel:back')window.location.href='/';else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>{})}
    $('back').onclick=()=>hostMessage('tunnel:back');$('fullscreen').onclick=()=>hostMessage('tunnel:fullscreen');
    let selectedDuration=30;
    document.querySelectorAll('.duration-pill').forEach(pill=>{
      pill.onclick=()=>{
        document.querySelectorAll('.duration-pill').forEach(p=>p.classList.remove('active'));
        pill.classList.add('active');
        selectedDuration=Number(pill.dataset.duration);
      };
    });
    $('create').onclick=()=>{if(hostAuthenticated)socket.emit('shake:createRoom',{duration:selectedDuration});else{pendingCreate=selectedDuration;auth()}};
    socket.on('shake:roomCreated',({code})=>{$('code').textContent=code;$('qr').innerHTML='';const url=location.origin+'/shake-player.html?code='+code;if(window.QRCode)new QRCode($('qr'),{text:url,width:380,height:380});else $('qr').textContent=url;screen('lobby')});
    socket.on('shake:playersUpdated',list=>{players=list||[];$('playerCount').textContent=`(${players.length})`;$('players').innerHTML=players.length?players.map(p=>`<div class="player-card"><span class="player-dot"></span><span class="player-name">${escapeHtml(p.name)}</span></div>`).join(''):'<div class="players-empty">РћС‡С–РєСѓС”РјРѕ СѓС‡Р°СЃРЅРёРєС–РІвЂ¦</div>'; $('start').disabled=!players.length});
    $('start').onclick=()=>socket.emit('shake:start');
    socket.on('shake:countdown',({count})=>{
      screen('countdown');
      $('countdown').textContent=count;
      $('countdown').style.animation='none';
      void $('countdown').offsetWidth;
      $('countdown').style.animation='countPop .78s ease-out';
    });
    socket.on('shake:started',({duration})=>{
      screen('playing');
      $('timer').textContent='0:'+String(duration).padStart(2,'0');
      window.dispatchEvent(new CustomEvent('wish:reset'));
      window.dispatchEvent(new CustomEvent('wish:started'));
      lastMoney=0;
    });
    socket.on('shake:timer',({timeLeft})=>$('timer').textContent=`${Math.floor(timeLeft/60)}:${String(timeLeft%60).padStart(2,'0')}`);
    socket.on('shake:aggregateUpdate', ({amount}) => {
      updateMoney(amount);
      window.dispatchEvent(new CustomEvent('wish:money', {
        detail: { amount: Number(amount) || 0 }
      }));
    });
    socket.on('shake:finished',({amount,leaderboard=[]})=>{
      updateMoney(amount);
      $('finalAmount').textContent=formatMoney(amount);
      window.shakeLeaderboard=leaderboard||[];
      renderLeaders();
      screen('finished');
      confetti();
    });
    $('leadersBtn').onclick=()=>$('leadersModal').classList.add('open');
    $('closeLeaders').onclick=()=>$('leadersModal').classList.remove('open');
    $('leadersModal').onclick=e=>{if(e.target===$('leadersModal'))$('leadersModal').classList.remove('open')};
    $('homeBtn').onclick=()=>{goHomeAfterReset=true;socket.emit('shake:reset')};
    socket.on('shake:reset',()=>{
      if(goHomeAfterReset){goHomeAfterReset=false;screen('setup')}
      else screen('lobby');
    });
    function renderLeaders(){
      const list=window.shakeLeaderboard||[];
      $('leadersList').innerHTML=list.length?list.map((p,i)=>`<div class="leader-row"><div class="leader-place">${i+1}</div><div class="leader-name">${escapeHtml(p.name)}</div><div class="leader-value">${formatMoney(p.amount)}</div></div>`).join(''):'<div class="players-empty">РќРµРјР°С” РґР°РЅРёС… РїСЂРѕ РІРЅРµСЃРєРё.</div>';
    }
    function formatMoney(v){return new Intl.NumberFormat('uk-UA').format(Math.round(v))+' в‚ґ'}
    function updateMoney(amount){amount=Number(amount)||0;$('amount').textContent=formatMoney(amount)}
    function confetti(){for(let i=0;i<70;i++){const c=document.createElement('i');c.className='confetti';c.style.left=Math.random()*100+'%';c.style.background=['#ffd75a','#55f59a','#66e9ff','#ff4fa3'][i%4];c.style.animationDelay=(-Math.random()*2)+'s';document.body.appendChild(c);setTimeout(()=>c.remove(),3300)}}
    function escapeHtml(v){const d=document.createElement('div');d.textContent=v;return d.innerHTML}
  