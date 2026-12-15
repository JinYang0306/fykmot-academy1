import {useEffect,useState,type CSSProperties} from 'react';
import * as XLSX from 'xlsx';
import {supabase,configured,authReady} from './lib';
import TreasureHunt from './TreasureHunt';
import {BookOpen,ClipboardCopy,Crown,Gamepad2,House,ImagePlus,LogIn,Medal,Plus,Radio,Settings,Timer,Users,Wifi,WifiOff,Trophy,Play,Pause,Eye,CheckCircle2,ArrowRight,RefreshCw,CalendarDays,LibraryBig,ShieldCheck,ExternalLink,Archive} from 'lucide-react';
type QuizAttempt={id:string;player_id:string;team_id:string|null;answer:string;is_correct:boolean|null;points_awarded:number;submitted_at:string};type IndividualStanding={player_id:string;display_name:string;score:number;attempted:number;correct:number;accuracy_percent:number;streak:number};type Player={id:string;display_name:string;team_id:string|null;is_host:boolean};type Team={id:string;name:string;emoji:string;color:string;score:number};type Question={id:string;title:string;topic:string;difficulty:string;points:number;time_limit:number;body:string;options:string[];correct_answer:string;explanation:string;media_url?:string|null};type Room={id:string;room_code:string;status:string;host_id:string;game_mode:string};type Camp={id:string;year:number;title:string;slug:string;description:string;status:string;starts_on:string|null;ends_on:string|null;registration_url:string|null};type Resource={id:string;camp_id:string|null;title:string;description:string;resource_type:string;url:string;is_published:boolean};
const seed:Question[]=[{id:'demo-1',title:'The Missing Angle',topic:'Geometry',difficulty:'Medium',points:100,time_limit:30,body:'In a triangle, two angles are 50° and 60°. Find the third angle.',options:['60°','70°','80°','90°'],correct_answer:'70°',explanation:'The angles in a triangle sum to 180°. Thus 180° − 50° − 60° = 70°.'},{id:'demo-2',title:'Number Pattern',topic:'Number Theory',difficulty:'Easy',points:100,time_limit:20,body:'Find the next number: 2, 6, 12, 20, 30, ?',options:['36','40','42','48'],correct_answer:'42',explanation:'The terms follow n(n+1), so the next term is 6 × 7 = 42.'},{id:'demo-3',title:'Counting Paths',topic:'Combinatorics',difficulty:'Hard',points:200,time_limit:60,body:'A person moves 3 steps right and 2 steps up. How many shortest paths are possible?',options:[],correct_answer:'10',explanation:'Choose two positions among five: C(5,2) = 10.'},{id:'demo-4',title:'Dice Probability',topic:'Probability',difficulty:'Medium',points:150,time_limit:40,body:'Two fair dice are rolled. What is the probability that their sum is 7?',options:['1/12','1/6','1/4','1/3'],correct_answer:'1/6',explanation:'There are 6 favourable outcomes among 36 equally likely outcomes.'}];
const defaults=[['Alpha','🔵','#478bd5'],['Beta','🟡','#d4a52d'],['Gamma','🟢','#269b70'],['Delta','🟣','#a477d8']];
export default function App(){
const [tab,S_tab]=useState('home'),[role,S_role]=useState<'host'|'student'>('student'),[room,S_room]=useState<Room|null>(null),[player,S_player]=useState<Player|null>(null),[players,S_players]=useState<Player[]>([]),[teams,S_teams]=useState<Team[]>([]),[teamNameDrafts,S_teamNameDrafts]=useState<Record<string,string>>({}),[questions,S_questions]=useState(seed),[selected,S_selected]=useState(seed.map(q=>q.id)),[mode,S_mode]=useState('buzzer'),[gameName,S_gameName]=useState('Math Challenge'),[idx,S_idx]=useState(0),[seconds,S_seconds]=useState(30),[running,S_running]=useState(false),[timerEndsAt,S_timerEndsAt]=useState<number|null>(null),[revealed,S_revealed]=useState(false),[winner,S_winner]=useState<string|null>(null),[toast,S_toast]=useState(''),[busy,S_busy]=useState(false),[code,S_code]=useState(''),[nickname,S_nickname]=useState(''),[draft,S_draft]=useState<Partial<Question>>({}),[editing,S_editing]=useState(false),[online,S_online]=useState(false),[liveQuestion,S_liveQuestion]=useState<Partial<Question>|null>(null),[answerDraft,S_answerDraft]=useState(''),[attempts,S_attempts]=useState<QuizAttempt[]>([]),[individualScores,S_individualScores]=useState<IndividualStanding[]>([]),[sessionQuestionCount,S_sessionQuestionCount]=useState(0);
const [camps,S_camps]=useState<Camp[]>([]),[resources,S_resources]=useState<Resource[]>([]),[isAdmin,S_isAdmin]=useState(false),[campYear,S_campYear]=useState(String(new Date().getFullYear())),[campTitle,S_campTitle]=useState(''),[campDescription,S_campDescription]=useState(''),[resourceTitle,S_resourceTitle]=useState(''),[resourceUrl,S_resourceUrl]=useState(''),[resourceType,S_resourceType]=useState('notes'),[resourceCamp,S_resourceCamp]=useState(''),[activeCampId,S_activeCampId]=useState(''),[adminEmail,S_adminEmail]=useState(''),[platformLoading,S_platformLoading]=useState(false),[currentUserId,S_currentUserId]=useState(''),[hostUnlocked,S_hostUnlocked]=useState(false),[hostLoginOpen,S_hostLoginOpen]=useState(false),[hostPassword,S_hostPassword]=useState(''),[hostUnlockBusy,S_hostUnlockBusy]=useState(false);
const demo=!configured,ids=selected,q=questions.find(x=>x.id===ids[idx])||questions[0],activeQ=(liveQuestion||q) as Question;const say=(s:string)=>{S_toast(s);window.setTimeout(()=>S_toast(''),2500)};
useEffect(()=>{if(!supabase)return;supabase.rpc('is_host_unlocked').then(({data,error})=>{if(!error)S_hostUnlocked(Boolean(data))})},[]);
async function unlockHost(){if(!supabase)return say('Connect Supabase before enabling Host access.');if(!hostPassword.trim())return say('Enter the Host password.');S_hostUnlockBusy(true);try{await authReady;const {error}=await supabase.functions.invoke('unlock-host',{body:{password:hostPassword}});if(error)throw error;S_hostUnlocked(true);S_hostLoginOpen(false);S_hostPassword('');S_role('host');if(room)S_tab(room.status==='live'?'game':'lobby');say('Host access granted.')}catch(e:any){say(e.message||'Incorrect password or Host authentication is unavailable.')}finally{S_hostUnlockBusy(false)}}
useEffect(()=>{
  if(!running)return;
  const tick=()=>{
    if(timerEndsAt!==null){
      const remaining=Math.max(0,Math.ceil((timerEndsAt-Date.now())/1000));
      S_seconds(remaining);
      if(remaining===0)S_running(false);
    }else{
      S_seconds(x=>{if(x<=1){S_running(false);return 0}return x-1});
    }
  };
  tick();
  const timer=window.setInterval(tick,timerEndsAt!==null?250:1000);
  return()=>clearInterval(timer);
},[running,timerEndsAt]);
useEffect(()=>{
  const client = supabase;
  if (!client) return;

  authReady.then(async()=>{
    const {data:{session}} = await client.auth.getSession();

    if (session) {
      S_currentUserId(session.user.id);

      const {data:qs} = await client
        .from('questions')
        .select('*')
        .order('created_at',{ascending:false});

      if (qs?.length) {
        S_questions(old=>[
          ...qs,
          ...old.filter(x=>String(x.id).startsWith('demo-'))
        ]);
        S_selected(old=>old.some(id=>!String(id).startsWith('demo-'))?old:qs.map((item:any)=>item.id));
      }

      // Restore the current room after a refresh. Supabase auth sessions persist,
      // and room_players keeps the user's current membership.
      const {data:membership}=await client
        .from('room_players')
        .select('*')
        .eq('id',session.user.id)
        .maybeSingle();

      if(membership){
        const [roomResult,hostAccess]=await Promise.all([
          client.from('rooms').select('*').eq('id',membership.room_id).maybeSingle(),
          client.rpc('is_host_unlocked')
        ]);
        const restoredRoom=roomResult.data;
        if(restoredRoom){
          S_player(membership as Player);
          S_room(restoredRoom as Room);
          S_mode(restoredRoom.game_mode);
          await recoverRoomState(restoredRoom.id);
          if(membership.is_host&&!hostAccess.data){
            S_role('student');
            S_hostLoginOpen(true);
            S_tab('home');
          }else{
            S_role(membership.is_host?'host':'student');
            S_tab(restoredRoom.status==='live'?'game':'lobby');
          }
        }
      }
    }
  }).catch(error=>console.error('Supabase session restore failed:',error));
},[]);

useEffect(() => {
  const client = supabase;
  if (!client) return;

  let alive = true;

 async function loadPlatform() {
    const db = supabase;
    if (!db) return;

    S_platformLoading(true);

    const [c, r, a, u] = await Promise.all([
      db.from('camps').select('*').order('year', { ascending: false }),
      db.from('resources').select('*').order('sort_order').order('created_at', { ascending: false }),
      db.rpc('is_platform_admin'),
      db.auth.getUser()
    ]);

    if (!alive) return;

    S_currentUserId(u.data.user?.id || '');
    if (c.data) S_camps(c.data as Camp[]);
    if (r.data) S_resources(r.data as Resource[]);
    S_isAdmin(Boolean(a.data));
    S_platformLoading(false);
  }

  loadPlatform();

  const { data: { subscription } } = client.auth.onAuthStateChange(() => {
    void loadPlatform();
  });

  return () => {
    alive = false;
    subscription.unsubscribe();
  };
}, [configured]);

useEffect(()=>{
  const client = supabase;
  if (!client || !room) return;const c=client.channel('room-'+room.id).on('postgres_changes',{event:'*',schema:'public',table:'room_players',filter:`room_id=eq.${room.id}`},()=>refresh()).on('postgres_changes',{event:'*',schema:'public',table:'room_teams',filter:`room_id=eq.${room.id}`},()=>refresh()).on('postgres_changes',{event:'*',schema:'public',table:'rooms',filter:`id=eq.${room.id}`},payload=>{const r=payload.new as Room;S_room(r);if(r.status==='live')S_tab('game')}).on('postgres_changes',{event:'*',schema:'public',table:'game_state',filter:`room_id=eq.${room.id}`},p=>{const v=p.new as any;if(v.current_question_index!==undefined){S_idx(v.current_question_index);S_tab('game');}const eventEndsAt=v.timer_ends_at?new Date(v.timer_ends_at).getTime():null;const eventRunning=Boolean(v.timer_running)&&eventEndsAt!==null&&eventEndsAt>Date.now();if(v.seconds_remaining!==undefined)S_seconds(eventRunning?Math.max(0,Math.ceil((eventEndsAt!-Date.now())/1000)):v.seconds_remaining);if(v.timer_ends_at!==undefined)S_timerEndsAt(eventEndsAt);if(v.timer_running!==undefined)S_running(eventRunning);if(v.answer_revealed!==undefined)S_revealed(v.answer_revealed);if(v.buzz_winner_id!==undefined)S_winner(v.buzz_winner_id);if(v.current_question_index!==undefined)void recoverRoomState(room.id)})
  .on('postgres_changes',{event:'*',schema:'public',table:'question_attempts',filter:`room_id=eq.${room.id}`},()=>{void refreshAttempts(room.id,idx);void refreshLeaderboard(room.id)}).subscribe(s=>{S_online(s==='SUBSCRIBED');if(s==='SUBSCRIBED')void recoverRoomState(room.id)});return()=>{client.removeChannel(c)}},[room?.id,idx]);
useEffect(()=>{if(!room||!supabase||room.status!=='live')return;void syncLiveQuestion(room.id,idx);void refreshAttempts(room.id,idx);if(tab==='scores')void refreshLeaderboard(room.id)},[room?.id,idx,role,revealed,room?.status,tab,mode,player?.id]);
useEffect(()=>{if(!room||!supabase)return;const recover=()=>{if(document.visibilityState==='visible')void recoverRoomState(room.id)};window.addEventListener('online',recover);document.addEventListener('visibilitychange',recover);return()=>{window.removeEventListener('online',recover);document.removeEventListener('visibilitychange',recover)}},[room?.id,idx,player?.id]);
useEffect(()=>{
   if(!room||!supabase)return;
   const client=supabase;let active=true;let lastStatus=room.status;
   const syncRoomAndTimer=async()=>{
     const [roomResult,stateResult]=await Promise.all([
       client.from('rooms').select('status').eq('id',room.id).maybeSingle(),
       client.from('game_state').select('current_question_index,seconds_remaining,answer_revealed,buzz_winner_id,timer_running,timer_ends_at').eq('room_id',room.id).maybeSingle()
     ]);
     if(!active)return;
     if(!roomResult.error&&roomResult.data){
       const status=roomResult.data.status;
       S_room(current=>current?{...current,status}:current);
       if(status==='live'){
         S_tab('game');
         if(lastStatus!=='live'){lastStatus='live';void recoverRoomState(room.id);}
       }else lastStatus=status;
     }
     if(!stateResult.error&&stateResult.data){
       const state=stateResult.data;
       if(state.current_question_index!==undefined)S_idx(state.current_question_index);
       if(state.answer_revealed!==undefined)S_revealed(state.answer_revealed);
       if(state.buzz_winner_id!==undefined)S_winner(state.buzz_winner_id);
       const endsAt=state.timer_ends_at?new Date(state.timer_ends_at).getTime():null;
       const isRunning=Boolean(state.timer_running)&&endsAt!==null&&endsAt>Date.now();
       S_seconds(isRunning?Math.max(0,Math.ceil((endsAt!-Date.now())/1000)):state.seconds_remaining);
       S_running(isRunning);S_timerEndsAt(endsAt);
     }
   };
   void syncRoomAndTimer();
   const poll=window.setInterval(syncRoomAndTimer,1500);
   return()=>{active=false;window.clearInterval(poll)};
 },[room?.id]);
useEffect(()=>{
  if(!room||!supabase)return;
  let active=true;
  supabase.from('game_state')
    .select('current_question_index,seconds_remaining,answer_revealed,buzz_winner_id,timer_running,timer_ends_at')
    .eq('room_id',room.id).maybeSingle()
    .then(({data,error})=>{
      if(!active||error||!data)return;
      S_idx(data.current_question_index);
      S_seconds(data.seconds_remaining);
      S_revealed(data.answer_revealed);
      S_winner(data.buzz_winner_id);
      S_running(Boolean(data.timer_running));
      S_timerEndsAt(data.timer_ends_at?new Date(data.timer_ends_at).getTime():null);
    });
  return()=>{active=false};
},[room?.id]);
async function refresh(roomId?: string) {
  const client = supabase;
  const id = roomId || room?.id;

  if (!client || !id) return;

  const [p, t] = await Promise.all([
    client.from('room_players').select('*').eq('room_id', id),
    client.from('room_teams').select('*').eq('room_id', id)
  ]);

  if (p.data) S_players(p.data);
  if (t.data) S_teams(t.data);
}
async function syncLiveQuestion(roomId:string,questionIndex:number){
  if(!supabase||!roomId)return;
  const {data,error}=await supabase.rpc('get_room_quiz_question',{p_room_id:roomId,p_question_index:questionIndex});
  if(!error)S_liveQuestion(data?(data as Partial<Question>):null);
}
async function refreshAttempts(roomId?:string,questionIndex=idx){
  if(!supabase||!roomId&&!room)return;
  const id=roomId||room!.id;
  if(player?.is_host){
    const {data,error}=await supabase.rpc('get_room_quiz_attempts',{p_room_id:id,p_question_index:questionIndex});
    if(!error)S_attempts((data||[]) as QuizAttempt[]);
  }else{
    const {data,error}=await supabase.from('question_attempts').select('*').eq('room_id',id).eq('question_index',questionIndex).order('submitted_at');
    if(!error)S_attempts((data||[]) as QuizAttempt[]);
  }
}
async function submitAnswer(){
  if(!room||!answerDraft.trim())return say('Enter your answer first.');
  if(demo){
    S_attempts(v=>[...v,{id:crypto.randomUUID(),player_id:player?.id||'demo',team_id:player?.team_id||null,answer:answerDraft,is_correct:null,points_awarded:0,submitted_at:new Date().toISOString()}]);
    S_answerDraft('');
    say('Answer submitted. Waiting for the Trainer to review it.');
    return;
  }
  try{
    const {data,error}=await supabase!.rpc('submit_quiz_answer',{p_room_id:room.id,p_question_index:idx,p_answer:answerDraft});
    if(error)throw error;
    S_answerDraft('');
    say(data?.message||'Answer submitted. Waiting for the Trainer to review it.');
    await refreshAttempts(room.id,idx);
    await refresh(room.id);
  }catch(e:any){say(e.message||'Answer submission failed');}
}
async function refreshLeaderboard(roomId?:string){
  if(!supabase||!roomId&&!room)return;
  const {data,error}=await supabase.rpc('get_room_quiz_leaderboard',{p_room_id:roomId||room!.id});
  if(error)return;
  if(Array.isArray(data)&&data.some((item:any)=>item.player_id))S_individualScores(data as IndividualStanding[]);
}
async function recoverRoomState(roomId?:string){
  if(!supabase||!roomId&&!room)return;
  const id=roomId||room!.id;
  const [stateResult,manifestResult]=await Promise.all([
    supabase.from('game_state').select('current_question_index,seconds_remaining,answer_revealed,buzz_winner_id,timer_running,timer_ends_at').eq('room_id',id).maybeSingle(),
    supabase.rpc('get_room_quiz_manifest',{p_room_id:id})
  ]);
  if(stateResult.data){
    const s=stateResult.data;
    S_idx(s.current_question_index);S_seconds(s.seconds_remaining);S_revealed(s.answer_revealed);S_winner(s.buzz_winner_id);
    S_running(Boolean(s.timer_running));S_timerEndsAt(s.timer_ends_at?new Date(s.timer_ends_at).getTime():null);
  }
  if(manifestResult.data){
    S_sessionQuestionCount(Number(manifestResult.data.question_count)||0);
    S_gameName(manifestResult.data.session_name||'Math Challenge');
    if(manifestResult.data.game_mode)S_mode(manifestResult.data.game_mode);
  }
  await Promise.all([refresh(id),syncLiveQuestion(id,stateResult.data?.current_question_index??idx),refreshAttempts(id,stateResult.data?.current_question_index??idx),refreshLeaderboard(id)]);
}
async function gradeAttempt(attemptId:string,correct:boolean,points:number){
  if(!supabase||!room)return;
  const {error}=await supabase.rpc('grade_quiz_answer',{p_attempt_id:attemptId,p_is_correct:correct,p_points:points});
  if(error)return say(error.message);
  await refreshAttempts(room.id,idx);await refresh(room.id);say('Answer graded.');
}
async function importExcel(file?:File){
  if(!file)return;
  try{
    const workbook=XLSX.read(await file.arrayBuffer(),{type:'array'});
    const sheet=workbook.Sheets[workbook.SheetNames[0]];
    if(!sheet)return say('The Excel file has no worksheet.');
    const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:''});
    const imported:Question[]=rows.map((row,i)=>{
      const normalized=Object.fromEntries(Object.entries(row).map(([k,v])=>[k.trim().toLowerCase().replace(/[_-]+/g,' '),v]));
      const field=(...keys:string[])=>{for(const key of keys){const value=normalized[key];if(value!==undefined&&String(value).trim()!=='')return String(value).trim();}return '';};
      const optionsText=field('options','choices');
      return {id:crypto.randomUUID(),title:field('title','name')||`Question ${i+1}`,topic:field('topic','category')||'General',difficulty:(['Easy','Medium','Hard'].includes(field('difficulty'))?field('difficulty'):'Medium'),points:Number(field('points','score'))||100,time_limit:Number(field('time limit','seconds','time'))||30,body:field('question','body','question text'),options:optionsText?optionsText.split(/[|;\n]+/).map(x=>x.trim()).filter(Boolean):[],correct_answer:field('correct answer','answer','correct'),explanation:field('explanation','solution'),media_url:field('media url','image url')||null};
    }).filter(item=>item.body.trim()&&item.correct_answer.trim());
    if(!imported.length)return say('No valid rows found. Each row needs Question and Correct Answer.');
    if(supabase&&!demo){
      const user=(await supabase.auth.getUser()).data.user;
      if(!user)return say('Please sign in before importing.');
      const payload=imported.map(({id,...item})=>({...item,owner_id:user.id}));
      const {data,error}=await supabase.from('questions').insert(payload).select('*');
      if(error)throw error;
      S_questions(old=>[...(data as Question[]),...old]);
    }else S_questions(old=>[...imported,...old]);
    say(`Imported ${imported.length} questions.`);
  }catch(e:any){say(e.message||'Could not read this Excel file.');}
}
async function createRoom() {
  const client = supabase;
  S_busy(true);

  try {
    if (!client) {
      const r = {
        id: 'local-demo',
        room_code: String(Math.floor(100000 + Math.random() * 900000)),
        status: 'waiting',
        host_id: 'host',
        game_mode: mode
      };

      S_room(r);
      S_teams(defaults.map((x, i) => ({
        id: 'team-' + i,
        name: x[0],
        emoji: x[1],
        color: x[2],
        score: 0
      })));
      S_players([]);
      S_player({
        id: 'host',
        display_name: 'Host',
        team_id: null,
        is_host: true
      });
      say('Local demo room created.');
    } else {
      const { data, error } = await client.rpc('create_room', {
        p_game_mode: mode,
        p_camp_id: activeCampId || null
      });

      if (error) throw error;

      S_room(data);
      S_player({
        id: (await client.auth.getUser()).data.user!.id,
        display_name: 'Host',
        team_id: null,
        is_host: true
      });

      await refresh(data.id);
      say('Room created.');
    }

    S_tab('lobby');
  } catch (e: any) {
    say(e.message || 'Create room failed');
  } finally {
    S_busy(false);
  }
}

async function joinRoom() {
  const client = supabase;

  if (!code.trim() || !nickname.trim()) {
    return say('Enter Room Code and nickname.');
  }

  S_busy(true);

  try {
    if (!client) {
      if (!room || code !== room.room_code) {
        return say('In local preview, join the room created in this browser.');
      }

      const team = [...teams].sort((a,b)=>players.filter(p=>p.team_id===a.id).length-players.filter(p=>p.team_id===b.id).length)[0];
      const p = {
        id: crypto.randomUUID(),
        display_name: nickname,
        team_id: team?.id || null,
        is_host: false
      };

      S_players(v => [...v, p]);
      S_player(p);
      S_tab('lobby');
      say('Joined demo room.');
    } else {
      const { data, error } = await client.rpc('join_room', {
        p_room_code: code.trim(),
        p_display_name: nickname.trim(),
        p_team_id: null
      });

      if (error) throw error;

      S_player(data);

      const { data: r, error: re } = await client
        .from('rooms')
        .select('*')
        .eq('room_code', code.trim())
        .single();

      if (re) throw re;

      S_room(r);
      S_mode(r.game_mode);
      await refresh(r.id);
      await recoverRoomState(r.id);
      S_tab('lobby');
      say('Joined room.');
    }
  } catch (e: any) {
    say(e.message || 'Join failed');
  } finally {
    S_busy(false);
  }
}
async function action(a:string){
  if(!room)return;
  try{
    if(supabase&&!demo){
      if(a==='start'){
        const payload=ids.map(id=>questions.find(item=>item.id===id)).filter((item):item is Question=>Boolean(item)).map(item=>({...item}));
        if(!payload.length)throw new Error('Select at least one question before starting.');
        const {error:publishError}=await supabase.rpc('publish_room_quiz',{p_room_id:room.id,p_questions:payload,p_session_name:gameName});
        if(publishError)throw publishError;
      }
      const {data:gameState,error}=await supabase.rpc('host_game_action',{p_room_id:room.id,p_action:a,p_payload:{}});
      if(error)throw error;
      if(gameState){const nextIndex=Number(gameState.current_question_index??idx);const endsAt=gameState.timer_ends_at?new Date(gameState.timer_ends_at).getTime():null;const isRunning=Boolean(gameState.timer_running)&&endsAt!==null&&endsAt>Date.now();S_idx(nextIndex);S_seconds(isRunning?Math.max(0,Math.ceil((endsAt!-Date.now())/1000)):Number(gameState.seconds_remaining??seconds));S_timerEndsAt(endsAt);S_running(isRunning);S_revealed(Boolean(gameState.answer_revealed));S_winner(gameState.buzz_winner_id??null);await syncLiveQuestion(room.id,nextIndex);if(a==='start'||a==='next'){await refreshAttempts(room.id,nextIndex);await refresh(room.id);}}
    }else{
      if(a==='start'){
        S_room({...room,status:'live'});S_idx(0);S_seconds(q.time_limit);S_timerEndsAt(null);S_running(false);S_revealed(false);S_winner(null);S_liveQuestion(q);S_tab('game');
      }
      if(a==='next'){
        const nextIndex=Math.min(idx+1,ids.length-1);
        const nextQuestion=questions.find(x=>x.id===ids[nextIndex])||q;
        S_idx(nextIndex);S_seconds(nextQuestion.time_limit);S_timerEndsAt(null);S_running(false);S_revealed(false);S_winner(null);S_liveQuestion(nextQuestion);
      }
      if(a==='reveal')S_revealed(true);
      if(a==='end')S_room({...room,status:'ended'});
    }
    if(a==='start')S_tab('game');
    if(a==='start'||a==='next'){
      S_attempts([]);S_answerDraft('');
      if(supabase&&!demo)await recoverRoomState(room.id);
    }
    if(a==='start')say('Game started. Question 1 is ready.');
    else if(a==='next')say(`Moved to question ${idx+2}.`);
    else if(a==='reveal')say('Answer and explanation revealed.');
    else if(a==='end')say('Game ended.');
  }catch(e:any){say(e.message||'Action failed')}
}
async function changeTimer(action:'start'|'pause'|'reset'){
  if(!room)return;
  try{
    if(!supabase||demo){
      if(action==='start'){if(seconds<=0)S_seconds(activeQ.time_limit);S_timerEndsAt(null);S_running(true);}
      if(action==='pause')S_running(false);
      if(action==='reset'){S_running(false);S_timerEndsAt(null);S_seconds(activeQ.time_limit);}
      return;
    }
    const nextSeconds=action==='start'?(seconds>0?seconds:activeQ.time_limit):action==='reset'?activeQ.time_limit:null;
    const {data,error}=await supabase.rpc('set_room_timer',{
      p_room_id:room.id,p_action:action,p_seconds:nextSeconds
    });
    if(error)throw error;
    if(data){
      S_seconds(data.seconds_remaining);
      S_running(Boolean(data.timer_running));
      S_timerEndsAt(data.timer_ends_at?new Date(data.timer_ends_at).getTime():null);
    }
  }catch(e:any){say(e.message||'Timer update failed')}
}
async function toggleTimer(){await changeTimer(running?'pause':'start')}
async function resetTimer(){await changeTimer('reset')}
async function buzz(teamId:string){if(winner)return;try{if(supabase&&!demo){const {data,error}=await supabase.rpc('submit_buzz',{p_room_id:room!.id});if(error)throw error;S_winner(data)}else S_winner(teamId)}catch(e:any){say(e.message||'Buzz failed')}}
async function assignPlayerTeam(playerId:string,teamId:string){
  if(!room||!teamId)return;
  try{
    if(supabase&&!demo){
      const {error}=await supabase.rpc('assign_room_player_team',{p_room_id:room.id,p_player_id:playerId,p_team_id:teamId});
      if(error)throw error;
      await refresh(room.id);
    }else{
      S_players(old=>old.map(p=>p.id===playerId?{...p,team_id:teamId}:p));
    }
    say('Student team updated.');
  }catch(e:any){say(e.message||'Could not change student team.');}
}
async function renameTeam(teamId:string){const team=teams.find(t=>t.id===teamId);const name=(teamNameDrafts[teamId]??team?.name??'').trim();if(!team||!name)return say('Enter a team name.');if(name.length>30)return say('Team names must be 30 characters or fewer.');try{if(supabase&&!demo){const {error}=await supabase.rpc('rename_room_team',{p_room_id:room!.id,p_team_id:teamId,p_name:name});if(error)throw error;await refresh(room!.id);}else{S_teams(old=>old.map(t=>t.id===teamId?{...t,name}:t));}S_teamNameDrafts(old=>({...old,[teamId]:name}));say('Team name updated.')}catch(e:any){say(e.message||'Could not rename team.')}}
async function score(teamId:string,delta:number){try{if(supabase&&!demo){const {error}=await supabase.rpc('adjust_team_score',{p_room_id:room!.id,p_team_id:teamId,p_delta:delta});if(error)throw error;await refresh()}else S_teams(ts=>ts.map(t=>t.id===teamId?{...t,score:t.score+delta}:t));say('Score updated')}catch(e:any){say(e.message||'Score update failed')}}
async function upload(file?: File) {
  if (!file) return;
  if (file.size > 8 * 1024 * 1024)
    return say('Maximum file size is 8 MB.');

  const client = supabase;

  if (client && !demo) {
    const path = `questions/${crypto.randomUUID()}-${file.name}`;

    const { error } = await client.storage
      .from('question-media')
      .upload(path, file);

    if (error) return say(error.message);

    S_draft(d => ({
      ...d,
      media_url: client.storage
        .from('question-media')
        .getPublicUrl(path).data.publicUrl
    }));
  } else {
    S_draft(d => ({
      ...d,
      media_url: URL.createObjectURL(file)
    }));
  }
}
 
async function saveQuestion(){if(!draft.title||!draft.body||!draft.correct_answer)return say('Complete title, question and answer.');const item:Question={id:(draft.id&&!String(draft.id).startsWith('demo-'))?draft.id:crypto.randomUUID(),title:draft.title,topic:draft.topic||'General',difficulty:draft.difficulty||'Medium',points:Number(draft.points)||100,time_limit:Number(draft.time_limit)||30,body:draft.body,options:draft.options||[],correct_answer:draft.correct_answer,explanation:draft.explanation||'',media_url:draft.media_url};if(supabase&&!demo){const {error}=await supabase.from('questions').upsert({...item,owner_id:(await supabase.auth.getUser()).data.user?.id});if(error)return say(error.message)}S_questions(old=>old.some(x=>x.id===item.id)?old.map(x=>x.id===item.id?item:x):[...old,item]);S_editing(false);S_draft({});say('Question saved.')}
const nav=[['home','Home',House],['treasure','Treasure Hunt',Gamepad2],['camps','Camps',CalendarDays],['lobby','Lobby',Users],['game','Live Game',Radio],['bank','Question Bank',BookOpen],['resources','Resources',LibraryBig],['scores','Leaderboard',Trophy],['admin','Admin',ShieldCheck]] as const;
return <div className="app"><header className="hero"><div><small>FOON YEW KULAI · MATHEMATICS OLYMPIAD CAMP</small><h1>FYKMOT <span>Academy</span></h1><p>Think · Explore · Compete · Every Year</p></div><b className="frog">🐸</b></header><div className="rolebar"><b>{role==='host'?'👑 Host Console':'🎓 Student Portal'} {room&&<small>ROOM {room.room_code}</small>}</b><div><button className={role==='host'?'active':''} onClick={()=>{if(hostUnlocked)S_role('host');else{S_hostLoginOpen(true);S_tab('home')}}}>Host</button><button className={role==='student'?'active':''} onClick={()=>S_role('student')}>Student</button></div></div><nav>{nav.filter(([id])=>id!=='bank'||role==='host').map(([id,label,Icon])=><button key={id} className={tab===id?'active':''} onClick={()=>S_tab(id)}><Icon size={16}/>{label}</button>)}</nav>{!configured&&<div className="warning"><Settings size={17}/><span><b>Preview mode</b><br/>本地演示模式。配置 Supabase 后才能启用真实跨设备房间、数据库与实时同步。请查看 README。</span></div>}
{tab==='home'&&<main><div className="heading"><div><h2>{role==='host'?'Welcome, Host':'Join the Camp'}</h2><p>One room · Four teams · Up to 25 students · Flexible team sizes</p></div><span className="pill">{configured?'Backend configured':'Local preview'}</span></div>{role==='host'?<section className="card narrow"><div className="icon">🎮</div><h3>Create a Game Room</h3><p>Invite students with a six-digit Room Code.</p><label>Camp Edition<select value={activeCampId} onChange={e=>S_activeCampId(e.target.value)}><option value="">General / Practice Room</option>{camps.filter(c=>c.status==='published'||isAdmin).map(c=><option key={c.id} value={c.id}>{c.year} · {c.title}</option>)}</select></label><label>Game Mode<select value={mode} onChange={e=>S_mode(e.target.value)}><option value="buzzer">Team Quiz</option><option value="individual">Individual Quiz</option></select></label><button className="primary wide" disabled={busy} onClick={createRoom}><Plus size={16}/>{busy?'Creating…':'Create New Room'}</button></section>:<>{hostLoginOpen&&<section className="card narrow"><div className="icon">🔐</div><h3>Host Access</h3><p>Enter the shared FYKMOT Host password to unlock teacher controls.</p><label>Host Password<input type="password" value={hostPassword} onChange={e=>S_hostPassword(e.target.value)} placeholder="Enter shared password" autoComplete="current-password"/></label><button className="primary wide" disabled={hostUnlockBusy||!hostPassword.trim()} onClick={unlockHost}>{hostUnlockBusy?'Verifying…':'Verify & Enter Host Mode'}</button></section>}<section className="card narrow"><div className="icon">🎓</div><h3>Join a Room</h3><label>Room Code<input value={code} onChange={e=>S_code(e.target.value)} maxLength={6} placeholder="6-digit code"/></label><label>Your Nickname<input value={nickname} onChange={e=>S_nickname(e.target.value)} placeholder="Enter your name"/></label><button className="primary wide" disabled={busy} onClick={joinRoom}><LogIn size={16}/>Join Room</button></section></>}<div className="features"><div>🧠<b>Team Quiz</b><small>Everyone submits an answer; teams get one attempt.</small></div><div>👤<b>Individual Quiz</b><small>Each student answers independently.</small></div><div>📚<b>Question Bank</b><small>Reuse questions.</small></div></div></main>}
{tab==='treasure'&&<main><TreasureHunt role={role}/></main>}
{tab==='camps'&&<main><div className="heading"><div><h2>Camp Archive</h2><p>Every edition, one permanent home.</p></div><span className="pill">{camps.length} editions</span></div>{platformLoading&&<section className="card">Loading camp archive…</section>}{camps.length===0&&!platformLoading&&<section className="card empty"><CalendarDays size={28}/><h3>No published camps yet</h3><p>Past and upcoming editions will appear here once an administrator publishes them.</p></section>}<div className="campgrid">{camps.map(c=><section className="card campcard" key={c.id}><div className="campyear">FYKMOT · {c.year}<span>{c.status}</span></div><h3>{c.title}</h3><p>{c.description||'Mathematics, creativity and problem solving.'}</p><div className="campdates">{c.starts_on||'Date TBA'}{c.ends_on?` — ${c.ends_on}`:''}</div>{c.registration_url&&<a href={c.registration_url} target="_blank" rel="noreferrer">Registration <ExternalLink size={13}/></a>}</section>)}</div>{isAdmin&&<section className="card editor"><h3><Plus size={16}/> Create an annual camp</h3><label>Year<input type="number" min="2000" max="2200" value={campYear} onChange={e=>S_campYear(e.target.value)}/></label><label>Camp title<input value={campTitle} onChange={e=>S_campTitle(e.target.value)} placeholder="FYKMOT Camp 2027"/></label><label>Description<textarea rows={3} value={campDescription} onChange={e=>S_campDescription(e.target.value)}/></label><button className="primary wide" disabled={!campTitle.trim()||busy} onClick={async()=>{if(!supabase)return;S_busy(true);const slug=`fykmot-${campYear}-${campTitle.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}`;const {data,error}=await supabase.from('camps').insert({year:Number(campYear),title:campTitle.trim(),slug,description:campDescription,status:'draft',created_by:(await supabase.auth.getUser()).data.user?.id}).select().single();if(error)say(error.message);else{S_camps(v=>[data as Camp,...v]);S_campTitle('');S_campDescription('');say('Draft camp created. Publish it from the Admin section.')}S_busy(false)}}>Save camp draft</button></section>}</main>}
{tab==='resources'&&<main><div className="heading"><div><h2>Learning Resources</h2><p>Reusable notes, worksheets, solutions and recordings.</p></div><span className="pill">{resources.length} resources</span></div>{resources.length===0?<section className="card empty"><LibraryBig size={28}/><h3>Resource library is ready</h3><p>Published learning materials will be collected here across all camp editions.</p></section>:<section className="card">{resources.map(r=><div className="qrow" key={r.id}><div><b>{r.title}</b><small>{r.resource_type} · {r.description}</small></div><a href={r.url} target="_blank" rel="noreferrer" aria-label={`Open ${r.title}`}><ExternalLink size={16}/></a></div>)}</section>}{isAdmin&&<section className="card editor"><h3><Plus size={16}/> Add a resource link</h3><label>Title<input value={resourceTitle} onChange={e=>S_resourceTitle(e.target.value)} placeholder="Number Theory Notes"/></label><label>Resource URL<input type="url" value={resourceUrl} onChange={e=>S_resourceUrl(e.target.value)} placeholder="https://…"/></label><label>Type<select value={resourceType} onChange={e=>S_resourceType(e.target.value)}><option value="notes">Lecture notes</option><option value="worksheet">Worksheet</option><option value="solution">Solutions</option><option value="video">Video</option><option value="link">External link</option><option value="other">Other</option></select></label><label>Camp edition<select value={resourceCamp} onChange={e=>S_resourceCamp(e.target.value)}><option value="">General library</option>{camps.map(c=><option key={c.id} value={c.id}>{c.year} · {c.title}</option>)}</select></label><button className="primary wide" disabled={!resourceTitle.trim()||!/^https?:\/\//i.test(resourceUrl)||busy} onClick={async()=>{if(!supabase)return;S_busy(true);const {data,error}=await supabase.from('resources').insert({title:resourceTitle.trim(),url:resourceUrl.trim(),resource_type:resourceType,camp_id:resourceCamp||null,is_published:false,created_by:(await supabase.auth.getUser()).data.user?.id}).select().single();if(error)say(error.message);else{S_resources(v=>[data as Resource,...v]);S_resourceTitle('');S_resourceUrl('');say('Resource saved as draft. Publish it in Admin.')}S_busy(false)}}>Save resource draft</button></section>}</main>}
{tab==='admin'&&<main><div className="heading"><div><h2>Platform Administration</h2><p>Manage annual editions and shared learning content.</p></div><ShieldCheck/></div>{!configured?<section className="card empty"><h3>Backend setup required</h3><p>Connect Supabase and apply both database migrations to enable administration.</p></section>:!isAdmin?<section className="card"><h3>Administrator access required</h3><p>This account is not yet an appointed FYKMOT platform administrator. Admin access is deliberately not self-service.</p><label>Admin email<input type="email" value={adminEmail} onChange={e=>S_adminEmail(e.target.value)} placeholder="committee@example.com"/></label><button className="primary" disabled={!adminEmail.includes('@')} onClick={async()=>{const {error}=await supabase!.auth.signInWithOtp({email:adminEmail,options:{emailRedirectTo:window.location.origin}});say(error?error.message:'Sign-in link sent. Check your email, then return here.')}}>Send secure sign-in link</button><p>After signing in, copy your User ID from Supabase Authentication → Users. In SQL Editor, appoint the account:</p><pre className="sql">insert into public.platform_admins(user_id, display_name) values ('YOUR-AUTH-USER-UUID', 'FYKMOT Admin');</pre><p>Current session ID: <code>{currentUserId||'Loading…'}</code></p><p>Refresh this page after the trusted administrator has been added. Never share a service-role key.</p></section>:<><div className="statsgrid"><div className="stat"><b>{camps.length}</b><small>Camp editions</small></div><div className="stat"><b>{resources.length}</b><small>Resources</small></div><div className="stat"><b>{camps.filter(c=>c.status==='published').length}</b><small>Published camps</small></div></div><section className="card"><h3>Camp publishing</h3>{camps.map(c=><div className="qrow" key={c.id}><div><b>{c.year} · {c.title}</b><small>{c.status}</small></div><button onClick={async()=>{const status=c.status==='published'?'draft':'published';const {error}=await supabase!.from('camps').update({status,updated_at:new Date().toISOString()}).eq('id',c.id);if(error)say(error.message);else{S_camps(v=>v.map(x=>x.id===c.id?{...x,status}:x));say(`Camp ${status}.`)}}}>{c.status==='published'?'Unpublish':'Publish'}</button></div>)}</section><section className="card"><h3>Resource publishing</h3>{resources.map(r=><div className="qrow" key={r.id}><div><b>{r.title}</b><small>{r.resource_type} · {r.is_published?'Published':'Draft'}</small></div><button onClick={async()=>{const is_published=!r.is_published;const {error}=await supabase!.from('resources').update({is_published,updated_at:new Date().toISOString()}).eq('id',r.id);if(error)say(error.message);else{S_resources(v=>v.map(x=>x.id===r.id?{...x,is_published}:x));say(is_published?'Resource published.':'Resource unpublished.')}}}>{r.is_published?'Unpublish':'Publish'}</button></div>)}</section><section className="card"><h3><Archive size={16}/> Platform maintenance</h3><p>Use Supabase scheduled backups / database exports for disaster recovery. Review administrator membership regularly and remove access when committee roles change.</p><p><b>Current administrator User ID</b></p><code>{currentUserId||'Not signed in'}</code></section></>}</main>}
{tab==='lobby'&&<main><div className="heading"><div><h2>Waiting Lobby</h2><p>Participants and team assignments</p></div><span className="pill">{players.filter(p=>!p.is_host).length}/25 students joined</span></div><section className="card code"><small>SHARE THIS ROOM CODE</small><strong>{room?.room_code||'------'}</strong><button onClick={()=>room&&navigator.clipboard?.writeText(room.room_code).then(()=>say('Copied'))}><ClipboardCopy size={15}/>Copy Code</button></section><div className="teams">{teams.map(t=><section className="team" key={t.id} style={{'--tc':t.color} as CSSProperties}><b>{t.emoji} {t.name}</b><span>{players.filter(p=>p.team_id===t.id).length}</span><div className="members">{players.filter(p=>p.team_id===t.id).map(p=><small key={p.id}>{p.display_name}</small>)}</div><small>{t.score} pts</small></section>)}</div>{role==='host'&&<><section className="card"><h3>Team Management</h3><p>Rename teams at any time. Changes sync to everyone in this room.</p>{teams.map(t=><div className="qrow" key={t.id}><div style={{flex:1}}><b>{t.emoji} {t.name}</b><input aria-label={`New name for ${t.name}`} maxLength={30} value={teamNameDrafts[t.id]??t.name} onChange={e=>S_teamNameDrafts(old=>({...old,[t.id]:e.target.value}))} placeholder="Team name"/></div><button disabled={!(teamNameDrafts[t.id]??t.name).trim()||(teamNameDrafts[t.id]??t.name).trim()===t.name} onClick={()=>renameTeam(t.id)}>Save name</button></div>)}</section><section className="card"><h3>Student Team Assignment</h3><p>Host can move students between teams before the game starts. Students cannot change their own team.</p>{players.filter(p=>!p.is_host).map(p=><div className="qrow" key={p.id}><div><b>{p.display_name}</b><small>{teams.find(t=>t.id===p.team_id)?.name||'Unassigned'}</small></div><select value={p.team_id||''} onChange={e=>void assignPlayerTeam(p.id,e.target.value)}><option value="" disabled>Select team</option>{teams.map(t=><option key={t.id} value={t.id} >{t.emoji} {t.name} ({players.filter(x=>x.team_id===t.id).length}/4)</option>)}</select></div>)}</section><section className="card flexrow"><b>Host Controls</b><button className="primary" disabled={!room||!players.length} onClick={()=>action('start')}><Play size={15}/>Start Game</button></section></>}</main>}
{tab==='game'&&<main><div className="heading"><div><h2>Live Game</h2><p>{gameName} · {mode}</p></div><span className="pill live">● LIVE</span></div>{!room?<section className="card empty">🎮<h3>No active game</h3><p>Create or join a room first.</p></section>:<><section className="card question"><div className="meta"><span>{activeQ.topic}</span><span>{activeQ.difficulty}</span><span>{activeQ.points} pts</span><span>Question {idx+1}/{sessionQuestionCount||ids.length}</span></div><div className="clock"><Timer size={17}/>{seconds}s</div><h3>{activeQ.title}</h3><p>{activeQ.body}</p>{activeQ.media_url&&<img className="media" src={activeQ.media_url}/ >}{activeQ.options.length>0&&<div className="options">{activeQ.options.map((o,i)=>role==='student'&&!revealed?<button type="button" className={`option-choice ${answerDraft===o?'selected':''}`} style={{width:'100%',textAlign:'left',cursor:'pointer',border:answerDraft===o?'2px solid #478bd5':'1px solid #d8dee8',background:answerDraft===o?'#edf5ff':'white',color:'inherit',padding:'12px 14px',borderRadius:10,marginBottom:8}} onClick={()=>S_answerDraft(o)} key={i}>{String.fromCharCode(65+i)}. {o}</button>:<div className={revealed&&o===activeQ.correct_answer?'correct':''} key={i}>{String.fromCharCode(65+i)}. {o}{revealed&&o===activeQ.correct_answer&&<CheckCircle2 size={16}/>}</div>)}</div>}{revealed&&<div className="solution"><b>Answer: {activeQ.correct_answer}</b><p>{activeQ.explanation}</p></div>}</section>{role==='student'&&room.status==='live'&&!revealed&&!player?.is_host&&<section className="card"><h3>Your Answer</h3><p>{mode==='individual'?'Submit your own answer.':'One answer per team; coordinate with your teammates.'} Wrong answers do not block other participants.</p>{activeQ.options.length===0&&<input value={answerDraft} onChange={e=>S_answerDraft(e.target.value)} placeholder="Type your answer"/>}<button className="primary wide" disabled={!answerDraft.trim()||attempts.some(a=>mode==='individual'?a.player_id===player?.id:a.team_id===player?.team_id)} onClick={submitAnswer}>Submit Answer</button>{attempts.some(a=>mode==='individual'?a.player_id===player?.id:a.team_id===player?.team_id)&&<p className="hint">Your answer has been submitted for this question.</p>}</section>}{role==='host'&&<section className="card"><b>Game Controls</b><div className="controls"><button onClick={toggleTimer}>{running?<Pause size={15}/>:<Play size={15}/>}{running?'Pause':'Start'} Timer</button><button onClick={resetTimer}><RefreshCw size={15}/>Reset</button><button onClick={()=>action('reveal')}><Eye size={15}/>Reveal</button><button className="primary" onClick={()=>action('next')}><ArrowRight size={15}/>Next</button></div></section>}{role==='host'&&<section className="card"><h3>Student submissions</h3>{attempts.length===0?<p>No answers submitted yet.</p>:attempts.map(a=><div className="qrow" key={a.id}><div><b>{players.find(p=>p.id===a.player_id)?.display_name||'Participant'} · {teams.find(t=>t.id===a.team_id)?.name||'Individual'}</b><small>{a.answer} · {a.is_correct===null?'Pending':a.is_correct?'Correct':'Incorrect'} · {a.points_awarded} pts</small></div><div className="controls"><button onClick={()=>gradeAttempt(a.id,true,activeQ.points)}>Correct</button><button onClick={()=>gradeAttempt(a.id,false,0)}>Wrong</button></div></div>)}</section>}</>}</main>}
{tab==='bank'&&role==='host'&&<main><div className="heading"><div><h2>Question Bank</h2><p>Build once, reuse across game modes.</p></div><div className="controls"><label className="upload">Import Excel<input type="file" accept=".xlsx,.xls,.csv" onChange={e=>{void importExcel(e.target.files?.[0]);e.currentTarget.value=''}}/></label><button className="primary" onClick={()=>{S_draft({difficulty:'Medium',points:100,time_limit:30,options:[]});S_editing(true)}}><Plus size={15}/>Add Question</button></div></div>{editing&&<section className="card editor"><div className="flexrow"><b>{draft.id?'Edit':'New'} Question</b><button onClick={()=>S_editing(false)}>✕</button></div><label>Title<input value={draft.title||''} onChange={e=>S_draft(d=>({...d,title:e.target.value}))}/></label><label>Topic<input value={draft.topic||''} onChange={e=>S_draft(d=>({...d,topic:e.target.value}))}/></label><label>Question<textarea rows={3} value={draft.body||''} onChange={e=>S_draft(d=>({...d,body:e.target.value}))}/></label><label>Options (one per line)<textarea rows={3} value={(draft.options||[]).join('\\n')} onChange={e=>S_draft(d=>({...d,options:e.target.value.split('\\n').filter(Boolean)}))}/></label><label>Correct Answer<input value={draft.correct_answer||''} onChange={e=>S_draft(d=>({...d,correct_answer:e.target.value}))}/></label><label>Explanation<textarea rows={2} value={draft.explanation||''} onChange={e=>S_draft(d=>({...d,explanation:e.target.value}))}/></label><div className="three"><label>Difficulty<select value={draft.difficulty||'Medium'} onChange={e=>S_draft(d=>({...d,difficulty:e.target.value}))}><option>Easy</option><option>Medium</option><option>Hard</option></select></label><label>Points<input type="number" value={draft.points||100} onChange={e=>S_draft(d=>({...d,points:Number(e.target.value)}))}/></label><label>Seconds<input type="number" value={draft.time_limit||30} onChange={e=>S_draft(d=>({...d,time_limit:Number(e.target.value)}))}/></label></div><label className="upload"><ImagePlus size={16}/> Attach image / diagram / GIF<input type="file" accept="image/*" onChange={e=>upload(e.target.files?.[0])}/></label>{draft.media_url&&<img className="media" src={draft.media_url}/>}<button className="primary wide" onClick={saveQuestion}>Save Question</button></section>}<section className="card">{questions.map(item=><div className="qrow" key={item.id}><div><b>{item.title}</b><small>{item.topic} · {item.difficulty} · {item.points} pts</small></div><button onClick={()=>{S_draft(item);S_editing(true)}}><Eye size={16}/></button></div>)}</section><section className="card"><h3>Game Session Builder</h3><p className="hint">Excel columns: Title, Topic, Difficulty, Points, Time Limit, Question, Options, Correct Answer, Explanation. Separate multiple options with |.</p><label>Session Name<input value={gameName} onChange={e=>S_gameName(e.target.value)}/></label><label>Game Mode<select value={mode} onChange={e=>S_mode(e.target.value)}><option value="buzzer">Team Quiz</option><option value="individual">Individual Quiz</option></select></label>{questions.map(item=><label className="check" key={item.id}><input type="checkbox" checked={selected.includes(item.id)} onChange={e=>S_selected(v=>e.target.checked?[...v,item.id]:v.filter(x=>x!==item.id))}/>{item.title}</label>)}<button className="primary wide" disabled={!selected.length} onClick={()=>{S_idx(0);S_revealed(false);S_sessionQuestionCount(selected.length);say('Session selection saved. Host can publish it when starting the room.')}}>Apply Session Selection</button></section></main>}
{tab==='scores'&&<main><div className="heading"><div><h2>Leaderboard</h2><p>Team standings and score management</p></div><Trophy/></div>{mode==='individual'?<section className="card">{individualScores.map((p,i)=><div className="leader" key={p.player_id}><b>{['🥇','🥈','🥉','4'][i]||i+1}</b><div><strong>{p.display_name}</strong><small>{p.correct}/{p.attempted} correct · {p.accuracy_percent}% accuracy · 🔥 {p.streak} streak</small></div><b>{p.score} pts</b></div>)}</section>:<section className="card">{[...teams].sort((a,b)=>b.score-a.score).map((t,i)=><div className="leader" key={t.id}><b>{['🥇','🥈','🥉','4'][i]}</b><div><strong>{t.emoji} {t.name}</strong><small>{players.filter(p=>p.team_id===t.id).length} members</small></div><b>{t.score} pts</b></div>)}</section>}{role==='host'&&mode!=='individual'&&<section className="card"><b>Host Score Adjustment</b>{teams.map(t=><div className="score" key={t.id}><span>{t.emoji} {t.name}</span><button onClick={()=>score(t.id,-50)}>-50</button><button onClick={()=>score(t.id,50)}>+50</button></div>)}</section>}</main>}
<footer>FYKMOT · Mathematics Olympiad Platform <span>{online?<><Wifi size={13}/> Realtime connected</>:<><WifiOff size={13}/>{configured?'Connecting…':'Offline preview'}</>}</span></footer>{toast&&<div className="toast">{toast}</div>}</div>}
