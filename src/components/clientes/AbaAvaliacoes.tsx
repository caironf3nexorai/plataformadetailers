import React, { useEffect, useState } from 'react';
import {
  Star,
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  MessageCircle,
  MessageSquare,
  Pin,
  RefreshCw,
  Send,
  Car,
  ShieldCheck,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { montarLinkWhatsapp } from '../../utils/whatsapp';
import type { StatusAvaliacaoCliente } from '../../utils/avaliacoes';

interface AvaliacaoRegistro {
  id: string;
  nota: number | null;
  tags: string[];
  comentario: string | null;
  nome_exibicao: string | null;
  veiculo_exibicao: string | null;
  servicos_nomes: string[];
  status: StatusAvaliacaoCliente;
  visivel_publico: boolean;
  destaque: boolean;
  resposta_oficina: string | null;
  avaliado_em: string | null;
  created_at: string;
  cliente?: {
    id: string;
    nome: string;
    telefone: string | null;
  } | null;
}

interface AbaAvaliacoesProps {
  onPendentesTratativaChange?: (count: number) => void;
}

export const AbaAvaliacoes: React.FC<AbaAvaliacoesProps> = ({ onPendentesTratativaChange }) => {
  const { tenant } = useAuth();
  const { showSuccess, showError } = useToast();

  const [avaliacoes, setAvaliacoes] = useState<AvaliacaoRegistro[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState<'todas' | 'aguardando_tratativa' | 'publicada' | 'oculta'>('todas');
  const [respondendoId, setRespondendoId] = useState<string | null>(null);
  const [textoResposta, setTextoResposta] = useState<string>('');
  const [processandoId, setProcessandoId] = useState<string | null>(null);

  const carregarAvaliacoes = async () => {
    if (!tenant?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('avaliacoes_clientes')
        .select('*, cliente:clientes(id, nome, telefone)')
        .eq('tenant_id', tenant.id)
        .not('nota', 'is', null)
        .order('avaliado_em', { ascending: false });

      if (error) throw error;
      const lista = (data as AvaliacaoRegistro[]) || [];
      setAvaliacoes(lista);

      const pendentes = lista.filter((a) => a.status === 'aguardando_tratativa').length;
      if (onPendentesTratativaChange) {
        onPendentesTratativaChange(pendentes);
      }
      if (pendentes > 0 && filtro === 'todas') {
        // Mantém em todas mas destaca o alerta no topo
      }
    } catch (err: any) {
      console.error('[AbaAvaliacoes] Erro:', err);
      showError(err.message || 'Erro ao carregar avaliações.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    carregarAvaliacoes();
  }, [tenant?.id]);

  const executarModeracao = async (
    id: string,
    acao: 'publicar' | 'ocultar' | 'destacar' | 'remover_destaque' | 'responder',
    resposta?: string
  ) => {
    setProcessandoId(id);
    try {
      const { error } = await supabase.rpc('moderar_avaliacao_cliente', {
        p_avaliacao_id: id,
        p_acao: acao,
        p_resposta: resposta ?? null,
      });
      if (error) throw error;

      const msgs: Record<typeof acao, string> = {
        publicar: 'Avaliação aprovada e publicada no catálogo!',
        ocultar: 'Avaliação ocultada do catálogo público.',
        destacar: 'Avaliação fixada como destaque no topo!',
        remover_destaque: 'Destaque removido.',
        responder: 'Resposta pública salva com sucesso!',
      };
      showSuccess(msgs[acao]);
      if (acao === 'responder') {
        setRespondendoId(null);
        setTextoResposta('');
      }
      await carregarAvaliacoes();
    } catch (err: any) {
      showError(err.message || 'Erro ao moderar avaliação.');
    } finally {
      setProcessandoId(null);
    }
  };

  const handleChamarTratativaWhatsapp = (av: AvaliacaoRegistro) => {
    const tel = av.cliente?.telefone;
    if (!tel) {
      showError('Este cliente não tem telefone cadastrado.');
      return;
    }
    const nome = (av.cliente?.nome || av.nome_exibicao || 'amigo').split(/\s+/)[0];
    const msg =
      `Oi ${nome}, aqui é da ${tenant?.nome || 'nossa estética'}! ` +
      `Recebemos sua avaliação recente sobre o atendimento${av.veiculo_exibicao ? ` no seu ${av.veiculo_exibicao}` : ''}. ` +
      `Queremos entender o que não ficou 100% e resolver isso pessoalmente com você. Podemos conversar rapidinho?`;
    const link = montarLinkWhatsapp(tel, msg);
    if (link) window.open(link, '_blank');
  };

  const totalTratativa = avaliacoes.filter((a) => a.status === 'aguardando_tratativa').length;
  const publicadas = avaliacoes.filter((a) => a.visivel_publico);
  const mediaPublica =
    publicadas.length > 0
      ? publicadas.reduce((acc, a) => acc + (a.nota || 0), 0) / publicadas.length
      : 0;

  const filtradas = avaliacoes.filter((a) => {
    if (filtro === 'todas') return true;
    return a.status === filtro;
  });

  return (
    <div className="space-y-5">
      {/* Cards de resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <Card className="p-4 bg-graphite-900 border-amber-500/25 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
              Nota no Catálogo
            </span>
            <div className="text-2xl font-black font-mono text-white mt-0.5 flex items-center gap-1.5">
              <span>{mediaPublica > 0 ? mediaPublica.toFixed(1).replace('.', ',') : '—'}</span>
              <Star size={18} className="fill-amber-400 text-amber-400" />
            </div>
            <p className="text-[11px] text-vapor-400">Média das avaliações publicadas</p>
          </div>
        </Card>

        <Card className="p-4 bg-graphite-900 border-emerald-500/25 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Publicadas no Catálogo
            </span>
            <div className="text-2xl font-black font-mono text-white mt-0.5">
              {publicadas.length}
            </div>
            <p className="text-[11px] text-vapor-400">Visíveis no Catálogo e Orçamentos</p>
          </div>
          <ShieldCheck size={24} className="text-emerald-400/70" />
        </Card>

        <button
          type="button"
          onClick={() => setFiltro(filtro === 'aguardando_tratativa' ? 'todas' : 'aguardando_tratativa')}
          className={`text-left p-4 rounded-xl border transition cursor-pointer flex items-center justify-between ${
            totalTratativa > 0
              ? 'bg-rose-500/10 border-rose-500/40 hover:border-rose-400'
              : 'bg-graphite-900 border-graphite-700'
          }`}
        >
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
              Aguardando Tratativa (&lt; 3⭐)
            </span>
            <div className="text-2xl font-black font-mono text-white mt-0.5">
              {totalTratativa}
            </div>
            <p className="text-[11px] text-vapor-400">
              Retidas antes de ir ao catálogo
            </p>
          </div>
          <AlertTriangle size={24} className={totalTratativa > 0 ? 'text-rose-400' : 'text-vapor-500'} />
        </button>
      </div>

      {/* Filtros + Atualizar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 bg-graphite-900 p-1 rounded-xl border border-graphite-800 flex-wrap">
          {(
            [
              { id: 'todas', label: `Todas (${avaliacoes.length})` },
              { id: 'aguardando_tratativa', label: `Tratativa < 3⭐ (${totalTratativa})` },
              { id: 'publicada', label: `Publicadas (${publicadas.length})` },
              { id: 'oculta', label: 'Ocultas' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFiltro(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                filtro === f.id
                  ? 'bg-amber-500 text-graphite-950 font-bold'
                  : 'text-vapor-400 hover:text-vapor-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={carregarAvaliacoes}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg bg-graphite-800 hover:bg-graphite-700 text-vapor-200 border border-graphite-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Atualizar
        </button>
      </div>

      {/* Lista de Avaliações */}
      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-graphite-800 rounded-xl" />
          ))}
        </div>
      ) : filtradas.length === 0 ? (
        <Card className="p-8 bg-graphite-900 border-graphite-800 text-center space-y-2">
          <Star size={32} className="text-amber-500/40 mx-auto" />
          <p className="text-sm font-semibold text-vapor-200">
            {filtro === 'aguardando_tratativa'
              ? 'Nenhuma avaliação abaixo de 3 estrelas aguardando tratativa!'
              : 'Nenhuma avaliação recebida ainda.'}
          </p>
          <p className="text-xs text-vapor-400 max-w-md mx-auto">
            Ao finalizar um atendimento (ou no Radar de Conversão), clique em <strong>Pedir Avaliação</strong> para enviar o link verificado ao cliente via WhatsApp.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtradas.map((av) => {
            const isTratativa = av.status === 'aguardando_tratativa';
            const processando = processandoId === av.id;

            return (
              <Card
                key={av.id}
                className={`p-4 bg-graphite-900 border space-y-3 ${
                  isTratativa
                    ? 'border-rose-500/45 bg-rose-500/5'
                    : av.destaque
                    ? 'border-amber-500/45'
                    : 'border-graphite-800'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            size={15}
                            className={
                              n <= (av.nota || 0)
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-graphite-700'
                            }
                          />
                        ))}
                      </div>
                      <span className="text-sm font-bold text-vapor-100">
                        {av.cliente?.nome || av.nome_exibicao || 'Cliente'}
                      </span>
                      {av.veiculo_exibicao && (
                        <span className="text-xs text-vapor-400 flex items-center gap-1">
                          <Car size={12} className="text-amber-400" />
                          {av.veiculo_exibicao}
                        </span>
                      )}

                      {isTratativa ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-200 border border-rose-500/40">
                          Retida (&lt; 3⭐) — Tratar antes do catálogo
                        </span>
                      ) : av.visivel_publico ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          No Catálogo
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-graphite-800 text-vapor-400 border border-graphite-700">
                          Oculta
                        </span>
                      )}

                      {av.destaque && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          Destaque
                        </span>
                      )}
                    </div>

                    {av.servicos_nomes && av.servicos_nomes.length > 0 && (
                      <p className="text-[11px] text-vapor-400">
                        Serviços: <strong className="text-vapor-200">{av.servicos_nomes.join(' • ')}</strong>
                      </p>
                    )}

                    {av.comentario && (
                      <p className="text-xs text-vapor-200 bg-graphite-950/70 p-3 rounded-lg border border-graphite-800 leading-relaxed">
                        &ldquo;{av.comentario}&rdquo;
                      </p>
                    )}

                    {av.tags && av.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {av.tags.map((t, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 rounded-full bg-graphite-800 border border-graphite-700 text-[10px] text-vapor-300"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}

                    {av.resposta_oficina && (
                      <div className="p-2.5 rounded-lg bg-amber-500/5 border border-amber-500/20 text-xs text-vapor-200">
                        <span className="text-[10px] font-bold text-amber-400 uppercase block mb-0.5">
                          Sua resposta pública
                        </span>
                        {av.resposta_oficina}
                      </div>
                    )}
                  </div>

                  {/* Botões de Moderação */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isTratativa && av.cliente?.telefone && (
                      <button
                        type="button"
                        onClick={() => handleChamarTratativaWhatsapp(av)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-graphite-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle size={13} />
                        Tratar no WhatsApp
                      </button>
                    )}

                    {!av.visivel_publico ? (
                      <button
                        type="button"
                        disabled={processando}
                        onClick={() => executarModeracao(av.id, 'publicar')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 size={13} />
                        Publicar
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={processando}
                        onClick={() => executarModeracao(av.id, 'ocultar')}
                        className="px-2.5 py-1.5 rounded-lg bg-graphite-800 hover:bg-graphite-700 text-vapor-300 border border-graphite-700 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <EyeOff size={13} />
                        Ocultar
                      </button>
                    )}

                    {av.visivel_publico && (
                      <button
                        type="button"
                        disabled={processando}
                        onClick={() =>
                          executarModeracao(av.id, av.destaque ? 'remover_destaque' : 'destacar')
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                          av.destaque
                            ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                            : 'bg-graphite-800 border-graphite-700 text-vapor-300 hover:text-amber-300'
                        }`}
                      >
                        <Pin size={12} />
                        {av.destaque ? 'Destacada' : 'Destacar'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setRespondendoId(respondendoId === av.id ? null : av.id);
                        setTextoResposta(av.resposta_oficina || '');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-graphite-800 hover:bg-graphite-700 text-vapor-200 border border-graphite-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <MessageSquare size={12} />
                      Responder
                    </button>
                  </div>
                </div>

                {/* Caixa de resposta inline */}
                {respondendoId === av.id && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-graphite-800">
                    <input
                      type="text"
                      value={textoResposta}
                      onChange={(e) => setTextoResposta(e.target.value)}
                      placeholder="Escreva sua resposta pública de agradecimento ou esclarecimento..."
                      className="flex-1 px-3 py-2 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500"
                    />
                    <Button
                      type="button"
                      variant="primary"
                      disabled={processando}
                      onClick={() => executarModeracao(av.id, 'responder', textoResposta)}
                      className="text-xs px-4 py-2 flex items-center gap-1.5"
                    >
                      <Send size={13} />
                      Salvar Resposta
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
