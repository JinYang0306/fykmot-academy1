
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib';
import { Compass, Pickaxe, Flag, Coins, RefreshCw, Play } from 'lucide-react';

type Props = { role: 'host' | 'student' };

type Game = {
  id: string;
  room_code: string;
  status: string;
  current_round: number;
  active_team_index: number;
};

type Team = {
  id: string;
  team_order: number;
  name: string;
  emoji: string;
  color: string;
  gold: number;
  ap: number;
  score: number;
  pos_x: number;
  pos_y: number;
};

type Tile = {
  id: string;
  x: number;
  y: number;
  terrain: string;
  explored: boolean;
  treasure_type: string | null;
  treasure_found: boolean;
  trap_active: boolean;
};

const terrainEmoji: Record<string, string> = {
  plain: '🌱',
  forest: '🌳',
  mountain: '⛰️',
  desert: '🏜️',
  river: '🌊',
  ruins: '🏛️',
  castle: '🏰'
};

export default function TreasureHunt({ role }: Props) {
  const [game, setGame] = useState<Game | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [selected, setSelected] = useState('');
  const [message, setMessage] = useState('Create a game to begin.');
  const [challenge, setChallenge] = useState<any>(null);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [manualCorrect, setManualCorrect] = useState(true);

  const refresh = useCallback(async (id?: string) => {
    const client = supabase;
    const gameId = id || game?.id;

    if (!client || !gameId) return;

    const [g, t, m] = await Promise.all([
      client.from('treasure_games').select('*').eq('id', gameId).single(),
      client.from('treasure_teams').select('*').eq('game_id', gameId).order('team_order'),
      client.from('treasure_tiles').select('*').eq('game_id', gameId)
    ]);

    if (g.data) setGame(g.data as Game);

    if (t.data) {
      setTeams(t.data as Team[]);
      if (!selected) setSelected(t.data[0]?.id || '');
    }

    if (m.data) setTiles(m.data as Tile[]);
  }, [game?.id, selected]);

  useEffect(() => {
    if (!game?.id) return;

    const timer = window.setInterval(() => {
      void refresh(game.id);
    }, 2500);

    return () => window.clearInterval(timer);
  }, [game?.id, refresh]);

  async function createGame() {
    const client = supabase;

    if (!client) {
      setMessage('Supabase is not configured.');
      return;
    }

    setBusy(true);

    try {
      const { data, error } = await client.rpc('create_treasure_game');

      if (error) throw error;

      await refresh(data.id);
      setMessage('Game created! Share the room code with the players.');
    } catch (e: any) {
      setMessage(e.message || 'Could not create game.');
    } finally {
      setBusy(false);
    }
  }

  async function act(action: string, payload: Record<string, unknown> = {}) {
    const client = supabase;

    if (!client || !game || !selected) return;

    setBusy(true);

    try {
      const { data, error } = await client.rpc(
        'host_treasure_action',
        {
          p_game_id: game.id,
          p_team_id: selected,
          p_action: action,
          p_payload: payload
        }
      );

      if (error) throw error;

      if (action === 'explore' && data.found) {
        setChallenge({
          title: data.title,
          body: data.body,
          value: data.value
        });
        setAnswer('');
      } else if (action === 'resolve_treasure') {
        setMessage(data.correct
          ? 'Correct! Treasure collected!'
          : 'Incorrect. The treasure remains hidden.');
        setChallenge(null);
        setAnswer('');
      } else if (action === 'move') {
        setMessage('Moved successfully.');
      } else if (action === 'end_turn') {
        setMessage('Turn ended.');
      } else if (action === 'start') {
        setMessage('The hunt has begun!');
      } else if (action === 'explore') {
        setMessage('No treasure found here.');
      }

      await refresh();
    } catch (e: any) {
      setMessage(e.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  const activeTeam = teams.find(
    t => t.team_order === game?.active_team_index
  );

  const current = teams.find(t => t.id === selected);
  const isHost = role === 'host';

  if (!isHost) {
    return (
      <div className="rounded-xl border p-6 text-center">
        <h2 className="text-xl font-bold">🏴‍☠️ Treasure Hunt</h2>
        <p className="mt-3 text-gray-500">
          Student multiplayer access will be added in the next version.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 rounded-2xl border p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">🏴‍☠️ Treasure Hunt</h2>
          <p className="text-sm text-gray-500">
            Explore the map, solve challenges and collect treasure!
          </p>
        </div>
        <button
          onClick={() => void refresh()}
          className="rounded-lg border p-2"
          disabled={busy}
        >
          <RefreshCw size={18} />
        </button>
      </div>

      {!game ? (
        <div className="rounded-xl bg-slate-50 p-6 text-center">
          <Compass size={40} className="mx-auto mb-3" />
          <h3 className="text-lg font-bold">Start a new adventure</h3>
          <button
            onClick={() => void createGame()}
            disabled={busy}
            className="mt-4 rounded-xl bg-indigo-600 px-6 py-3 font-bold text-white disabled:opacity-50"
          >
            Create Treasure Hunt
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-indigo-50 p-3">
              <p className="text-xs text-gray-500">Room Code</p>
              <p className="text-2xl font-black tracking-widest">
                {game.room_code}
              </p>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <p className="text-xs text-gray-500">Round</p>
              <p className="text-2xl font-black">
                {game.current_round}/10
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3">
              <p className="text-xs text-gray-500">Status</p>
              <p className="text-lg font-bold capitalize">{game.status}</p>
            </div>
            <div className="rounded-xl bg-sky-50 p-3">
              <p className="text-xs text-gray-500">Active Team</p>
              <p className="text-lg font-bold">
                {activeTeam?.emoji} {activeTeam?.name || '—'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {game.status === 'waiting' && (
              <button
                onClick={() => void act('start')}
                disabled={busy}
                className="flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 font-bold text-white"
              >
                <Play size={17} /> Start Game
              </button>
            )}
            <button
              onClick={() => void act('end_turn')}
              disabled={busy || game.status !== 'live'}
              className="rounded-lg bg-slate-800 px-4 py-2 font-bold text-white disabled:opacity-40"
            >
              End Turn
            </button>
          </div>

          <div>
            <h3 className="mb-2 font-bold">Choose a team to inspect</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {teams.map(team => (
                <button
                  key={team.id}
                  onClick={() => setSelected(team.id)}
                  className={`rounded-xl border-2 p-3 text-left ${
                    selected === team.id
                      ? 'border-indigo-500 bg-indigo-50'
                      : 'border-gray-200'
                  }`}
                >
                  <div className="text-xl">{team.emoji}</div>
                  <div className="font-bold">{team.name}</div>
                  <div className="mt-1 flex items-center gap-1 text-sm">
                    <Coins size={14} /> {team.gold}
                  </div>
                  <div className="text-xs text-gray-500">
                    AP: {team.ap} · Score: {team.score}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-2 flex items-center gap-2 font-bold">
              <Compass size={18} /> Adventure Map
            </h3>
            <p className="mb-2 text-xs text-gray-500">
              Select an adjacent tile to move. Select your team's current
              tile to explore.
            </p>

            <div className="mx-auto grid max-w-[540px] grid-cols-9 gap-1">
              {Array.from({ length: 81 }, (_, i) => {
                const x = i % 9;
                const y = Math.floor(i / 9);
                const tile = tiles.find(t => t.x === x && t.y === y);
                const occupants = teams.filter(
                  t => t.pos_x === x && t.pos_y === y
                );

                return (
                  <button
                    key={`${x}-${y}`}
                    disabled={busy || !tile || game.status !== 'live'}
                    onClick={() => {
                      if (!current || !tile) return;

                      if (current.pos_x === x && current.pos_y === y) {
                        void act('explore');
                      } else {
                        void act('move', { x, y });
                      }
                    }}
                    className="relative aspect-square rounded-md border bg-slate-100 text-lg sm:text-2xl disabled:cursor-not-allowed"
                    title={`(${x}, ${y})`}
                  >
                    {occupants.length > 0 ? (
                      <span>{occupants.map(t => t.emoji).join('')}</span>
                    ) : tile.explored ? (
                      <span>{terrainEmoji[tile.terrain] || '🌱'}</span>
                    ) : (
                      <span>❔</span>
                    )}
                    {tile.explored && tile.treasure_type && !tile.treasure_found && (
                      <span className="absolute bottom-0 right-0 text-[9px]">
                        ✨
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {challenge && (
            <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4">
              <h3 className="text-lg font-bold">💎 Treasure Challenge</h3>
              <p className="mt-2 font-bold">{challenge.title}</p>
              <p className="mt-1">{challenge.body}</p>
              <p className="mt-2 text-sm font-bold">
                Reward: {challenge.value} gold
              </p>

              <input
                value={answer}
                onChange={e => setAnswer(e.target.value)}
                placeholder="Enter your answer"
                className="mt-3 w-full rounded-lg border bg-white p-3"
              />

              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={manual}
                  onChange={e => setManual(e.target.checked)}
                />
                Host judges the answer manually
              </label>

              {manual && (
                <label className="mt-2 flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={manualCorrect}
                    onChange={e => setManualCorrect(e.target.checked)}
                  />
                  Mark answer as correct
                </label>
              )}

              <button
                onClick={() => void act(
                  'resolve_treasure',
                  manual
                    ? { manual: true, manual_correct: manualCorrect }
                    : { answer }
                )}
                disabled={busy || (!manual && !answer.trim())}
                className="mt-3 rounded-lg bg-amber-600 px-5 py-2 font-bold text-white disabled:opacity-40"
              >
                Submit Answer
              </button>
            </div>
          )}

          <div className="rounded-xl bg-slate-50 p-4">
            <h3 className="mb-2 font-bold">🏆 Team Leaderboard</h3>
            {[...teams]
              .sort((a, b) => b.score - a.score || b.gold - a.gold)
              .map((team, i) => (
                <div
                  key={team.id}
                  className="flex items-center justify-between border-b py-2 last:border-0"
                >
                  <span>
                    {i + 1}. {team.emoji} {team.name}
                  </span>
                  <span className="font-bold">
                    {team.score} pts · {team.gold} gold
                  </span>
                </div>
              ))}
          </div>
        </>
      )}

      <div className="rounded-lg bg-slate-100 p-3 text-sm text-slate-700">
        {busy ? 'Processing...' : message}
      </div>
    </div>
  );
}
