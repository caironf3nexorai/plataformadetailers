import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Star,
  CheckCircle2,
  Car,
  Sparkles,
  ExternalLink,
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  MessageSquareHeart,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getFotoPublicUrl } from '../utils/imagens';
import {
  ROTULOS_NOTA,
  TAGS_AVALIACAO_MELHORIA,
  TAGS_AVALIACAO_POSITIVA,
} from '../utils/avaliacoes';

interface DadosAvaliacaoPublica {
  id: string;
  token_publico: string;
  ja_avaliado: boolean;
  nota: number | null;
  tags: string[];
  comentario: string | null;
  nome_exibicao: string | null;
  veiculo_exibicao: string | null;
  servicos_nomes: string[];
  autoriza_exibicao: boolean;
  status: string;
  oficina: {
    nome: string;
    slug?: string | null;
    cidade?: string | null;
    uf?: string | null;
    logo_url?: string | null;
    logo_path?: string | null;
    telefone?: string | null;
    google_avaliacao_url?: string | null;
  };
}

export const AvaliarAtendimentoPublico: React.FC = () => {
  const { token } = useParams<{ token: string }>();

  const [loading, setLoading] = useState(true);
  const [dados, setDados] = useState<DadosAvaliacaoPublica | null>(null);
  const [nota, setNota] = useState<number>(0);
  const [hoverNota, setHoverNota] = useState<number>(0);
  const [tagsSelecionadas, setTagsSelecionadas] = useState<string[]>([]);
  const [comentario, setComentario] = useState<string>('');
  const [nomeExibicao, setNomeExibicao] = useState<string>('');
  const [autorizaExibicao, setAutorizaExibicao] = useState<boolean>(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultadoEnvio, setResultadoEnvio] = useState<{
    nota: number;
    status: string;
    sugerir_google: boolean;
    google_avaliacao_url: string | null;
  } | null>(null);
  const [copiadoGoogle, setCopiadoGoogle] = useState(false);

  useEffect(() => {
    const carregar = async () => {
      if (!token) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const { data, error } = await supabase.rpc('obter_avaliacao_publica', {
          p_token: token,
        });
        if (error) throw error;
        if (data) {
          const parsed = data as DadosAvaliacaoPublica;
          setDados(parsed);
          setNomeExibicao(parsed.nome_exibicao || '');
          if (parsed.ja_avaliado && parsed.nota) {
            setNota(parsed.nota);
            setComentario(parsed.comentario || '');
            setResultadoEnvio({
              nota: parsed.nota,
              status: parsed.status,
              sugerir_google: parsed.nota >= 4 && Boolean(parsed.oficina?.google_avaliacao_url),
              google_avaliacao_url: parsed.oficina?.google_avaliacao_url || null,
            });
          }
        }
      } catch (err: any) {
        console.error('[AvaliarAtendimentoPublico] Erro:', err);
      } finally {
        setLoading(false);
      }
    };
    carregar();
  }, [token]);

  const notaVisual = hoverNota || nota;
  const tagsDisponiveis = nota > 0 && nota < 3 ? TAGS_AVALIACAO_MELHORIA : TAGS_AVALIACAO_POSITIVA;

  const toggleTag = (tag: string) => {
    setTagsSelecionadas((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleEnviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (nota < 1 || nota > 5) {
      setErro('Toque nas estrelas para escolher sua nota de 1 a 5.');
      return;
    }

    setEnviando(true);
    setErro(null);
    try {
      const { data, error } = await supabase.rpc('enviar_avaliacao_publica', {
        p_token: token,
        p_nota: nota,
        p_tags: tagsSelecionadas,
        p_comentario: comentario.trim() || null,
        p_autoriza_exibicao: autorizaExibicao,
        p_nome_exibicao: nomeExibicao.trim() || null,
      });

      if (error) throw error;

      setResultadoEnvio({
        nota,
        status: data?.status || (nota < 3 ? 'aguardando_tratativa' : 'publicada'),
        sugerir_google: Boolean(data?.sugerir_google),
        google_avaliacao_url: data?.google_avaliacao_url || dados?.oficina?.google_avaliacao_url || null,
      });
    } catch (err: any) {
      setErro(err.message || 'Não foi possível enviar sua avaliação. Tente novamente.');
    } finally {
      setEnviando(false);
    }
  };

  const handleCopiarEIrGoogle = async () => {
    const url = resultadoEnvio?.google_avaliacao_url;
    if (!url) return;
    if (comentario.trim()) {
      try {
        await navigator.clipboard.writeText(comentario.trim());
        setCopiadoGoogle(true);
      } catch {
        // segue abrindo o Google mesmo se clipboard falhar
      }
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-graphite-950 text-vapor-100 flex items-center justify-center p-6">
        <div className="w-8 h-8 border-2 border-amber-500/20 border-t-amber-500 rounded-full animate-spin" />
      </div>
    );
  }

  if (!dados) {
    return (
      <div className="min-h-screen bg-graphite-950 text-vapor-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full p-8 rounded-2xl bg-graphite-900 border border-graphite-800 text-center space-y-4">
          <AlertTriangle size={36} className="text-amber-400 mx-auto" />
          <h1 className="font-display text-lg font-bold uppercase tracking-wide">
            Link de Avaliação Inválido
          </h1>
          <p className="text-xs text-vapor-400 leading-relaxed">
            Este link de avaliação não foi encontrado ou já expirou. Caso queira avaliar um serviço recente, solicite um novo link à estética.
          </p>
        </div>
      </div>
    );
  }

  const logoSrc = dados.oficina.logo_url || (dados.oficina.logo_path ? getFotoPublicUrl(dados.oficina.logo_path) : null);

  return (
    <div className="min-h-screen bg-graphite-950 text-vapor-100 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl bg-graphite-900 border border-graphite-800 shadow-2xl overflow-hidden">
        {/* Topo da Oficina */}
        <div className="p-6 bg-gradient-to-b from-graphite-800/80 to-graphite-900 border-b border-graphite-800 text-center space-y-3">
          {logoSrc ? (
            <img
              src={logoSrc}
              alt={dados.oficina.nome}
              className="w-16 h-16 rounded-2xl object-cover mx-auto border border-amber-500/30 shadow-lg"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
              <Sparkles size={26} />
            </div>
          )}

          <div>
            <h1 className="font-display text-lg font-bold uppercase tracking-wider text-white">
              {dados.oficina.nome}
            </h1>
            <div className="inline-flex items-center gap-1.5 mt-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
              <ShieldCheck size={12} />
              Atendimento Verificado
            </div>
          </div>

          {/* Resumo do serviço realizado */}
          <div className="p-3 rounded-xl bg-graphite-950/80 border border-graphite-800 text-xs space-y-1.5">
            {dados.veiculo_exibicao && (
              <div className="flex items-center justify-center gap-1.5 text-vapor-200 font-semibold">
                <Car size={13} className="text-amber-400" />
                <span>{dados.veiculo_exibicao}</span>
              </div>
            )}
            {dados.servicos_nomes && dados.servicos_nomes.length > 0 && (
              <div className="flex flex-wrap justify-center gap-1">
                {dados.servicos_nomes.map((srv, idx) => (
                  <span
                    key={idx}
                    className="px-2 py-0.5 rounded bg-graphite-800 text-[11px] text-vapor-300 border border-graphite-700"
                  >
                    {srv}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Corpo: Formulário OU Tela de Obrigado */}
        {resultadoEnvio ? (
          <div className="p-6 text-center space-y-5">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
              {resultadoEnvio.nota < 3 ? <MessageSquareHeart size={28} /> : <CheckCircle2 size={28} />}
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold text-white">
                {resultadoEnvio.nota < 3
                  ? 'Obrigado pela sua sinceridade!'
                  : 'Avaliação enviada com sucesso!'}
              </h2>
              <div className="flex items-center justify-center gap-1 pt-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    size={22}
                    className={
                      n <= resultadoEnvio.nota
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-graphite-700'
                    }
                  />
                ))}
              </div>
              <p className="text-xs text-vapor-300 leading-relaxed pt-2">
                {resultadoEnvio.nota < 3
                  ? `Sua mensagem foi enviada diretamente ao responsável pela ${dados.oficina.nome} para entrarmos em contato e resolver qualquer detalhe com você.`
                  : `Sua opinião ajuda muito o trabalho da ${dados.oficina.nome} e ajuda outros motoristas a escolherem com confiança.`}
              </p>
            </div>

            {/* Alavanca dupla: para notas 4 e 5, convida para colar também no Google Maps */}
            {resultadoEnvio.sugerir_google && resultadoEnvio.google_avaliacao_url && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-3">
                <p className="text-xs text-amber-200 font-medium">
                  Curtiu o resultado? Se puder deixar essas estrelinhas também no Google Maps, ajuda demais nossa oficina!
                </p>
                <button
                  type="button"
                  onClick={handleCopiarEIrGoogle}
                  className="w-full py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-graphite-950 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-lg shadow-amber-500/20"
                >
                  {copiadoGoogle ? <Check size={15} /> : comentario.trim() ? <Copy size={15} /> : <ExternalLink size={15} />}
                  <span>
                    {comentario.trim()
                      ? 'Copiar comentário e avaliar no Google'
                      : 'Avaliar também no Google Maps'}
                  </span>
                </button>
              </div>
            )}

            {dados.oficina.slug && (
              <Link
                to={`/agendar/${dados.oficina.slug}`}
                className="inline-flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300 font-medium"
              >
                <span>Ver catálogo de serviços da {dados.oficina.nome}</span>
                <ExternalLink size={13} />
              </Link>
            )}
          </div>
        ) : (
          <form onSubmit={handleEnviar} className="p-6 space-y-5">
            {/* Estrelas */}
            <div className="text-center space-y-2">
              <p className="text-sm font-semibold text-vapor-100">
                Como ficou o resultado no seu carro?
              </p>
              <div className="flex items-center justify-center gap-2 py-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onMouseEnter={() => setHoverNota(n)}
                    onMouseLeave={() => setHoverNota(0)}
                    onClick={() => {
                      setNota(n);
                      setTagsSelecionadas([]);
                      setErro(null);
                    }}
                    className="p-1 transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                    aria-label={`${n} estrelas`}
                  >
                    <Star
                      size={36}
                      className={
                        n <= notaVisual
                          ? 'fill-amber-400 text-amber-400 drop-shadow-[0_0_8px_rgba(245,158,11,0.45)]'
                          : 'text-graphite-700 hover:text-amber-500/50'
                      }
                    />
                  </button>
                ))}
              </div>
              <p className="text-xs font-semibold text-amber-300 min-h-[18px]">
                {notaVisual > 0 ? ROTULOS_NOTA[notaVisual] : 'Toque em uma estrela acima'}
              </p>
            </div>

            {/* Tags rápidas de 1 toque */}
            {nota > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] text-vapor-400 text-center">
                  {nota < 3 ? 'O que podemos melhorar? (opcional)' : 'O que você mais gostou? (opcional)'}
                </p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {tagsDisponiveis.map((tag) => {
                    const ativa = tagsSelecionadas.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`px-3 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                          ativa
                            ? nota < 3
                              ? 'bg-rose-500/20 border-rose-400 text-rose-200 font-semibold'
                              : 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                            : 'bg-graphite-950 border-graphite-700 text-vapor-300 hover:border-graphite-600'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Comentário opcional */}
            <div className="space-y-1.5">
              <textarea
                rows={3}
                maxLength={600}
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                placeholder={
                  nota > 0 && nota < 3
                    ? 'Conte o que não ficou legal para que o responsável possa resolver com você...'
                    : 'Conte em poucas palavras como foi sua experiência (opcional)...'
                }
                className="w-full p-3 rounded-xl bg-graphite-950 border border-graphite-700 text-xs text-vapor-100 placeholder:text-vapor-500 outline-none focus:border-amber-500 resize-none"
              />
            </div>

            {/* Nome e autorização (apenas para notas >= 3) */}
            {nota >= 3 && (
              <div className="space-y-2.5 p-3 rounded-xl bg-graphite-950/70 border border-graphite-800">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-vapor-400 shrink-0">Seu primeiro nome:</span>
                  <input
                    type="text"
                    maxLength={40}
                    value={nomeExibicao}
                    onChange={(e) => setNomeExibicao(e.target.value)}
                    placeholder="Ex: Carlos"
                    className="flex-1 px-2.5 py-1 bg-graphite-900 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500"
                  />
                </div>
                <label className="flex items-start gap-2 text-[11px] text-vapor-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autorizaExibicao}
                    onChange={(e) => setAutorizaExibicao(e.target.checked)}
                    className="mt-0.5 accent-amber-500 rounded"
                  />
                  <span>
                    Autorizo exibir meu primeiro nome e avaliação no catálogo da oficina.
                  </span>
                </label>
              </div>
            )}

            {erro && (
              <p className="text-xs text-rose-400 text-center font-medium">{erro}</p>
            )}

            <button
              type="submit"
              disabled={enviando || nota < 1}
              className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-graphite-950 font-bold text-sm uppercase tracking-wider transition disabled:opacity-40 cursor-pointer shadow-lg shadow-amber-500/20"
            >
              {enviando ? 'Enviando...' : 'Enviar Avaliação'}
            </button>
          </form>
        )}
      </div>

      <span className="mt-6 text-[10px] font-mono text-vapor-600 uppercase tracking-widest">
        Avaliação Verificada • NuvemWash
      </span>
    </div>
  );
};
