import React from 'react';
import { Star, ShieldCheck, Car, Quote, MessageSquare } from 'lucide-react';
import type { ResumoAvaliacoesPublicas } from '../../utils/avaliacoes';

interface BlocoAvaliacoesPublicasProps {
  resumo?: ResumoAvaliacoesPublicas | null;
  titulo?: string;
  subtitulo?: string;
  maxItens?: number;
  compacto?: boolean;
}

export const BlocoAvaliacoesPublicas: React.FC<BlocoAvaliacoesPublicasProps> = ({
  resumo,
  titulo = 'Avaliações de Clientes Reais',
  subtitulo,
  maxItens = 6,
  compacto = false,
}) => {
  if (!resumo || resumo.total === 0 || !resumo.itens || resumo.itens.length === 0) {
    return null;
  }

  const itensExibidos = resumo.itens.slice(0, maxItens);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-graphite-800 pb-3">
        <div>
          <h2 className="font-display text-sm sm:text-base font-bold text-vapor-100 uppercase tracking-wider flex items-center gap-2">
            <Star size={17} className="fill-amber-400 text-amber-400" />
            <span>{titulo}</span>
          </h2>
          {subtitulo && (
            <p className="text-xs text-vapor-400 mt-0.5">{subtitulo}</p>
          )}
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 self-start sm:self-center">
          <Star size={14} className="fill-amber-400 text-amber-400" />
          <span className="font-mono text-sm font-black text-amber-300">
            {Number(resumo.media || 0).toFixed(1).replace('.', ',')}
          </span>
          <span className="text-[11px] text-vapor-300">
            • {resumo.total} {resumo.total === 1 ? 'avaliação verificada' : 'avaliações verificadas'}
          </span>
        </div>
      </div>

      <div className={`grid grid-cols-1 ${compacto ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'} gap-3.5`}>
        {itensExibidos.map((av) => (
          <div
            key={av.id}
            className={`p-4 rounded-xl bg-graphite-900 border flex flex-col justify-between gap-3 ${
              av.destaque || av.corresponde_servico
                ? 'border-amber-500/35 shadow-md shadow-amber-500/5'
                : 'border-graphite-800'
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      size={13}
                      className={
                        n <= av.nota ? 'fill-amber-400 text-amber-400' : 'text-graphite-700'
                      }
                    />
                  ))}
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-400">
                  <ShieldCheck size={11} />
                  Verificado
                </span>
              </div>

              {av.comentario ? (
                <p className="text-xs text-vapor-200 leading-relaxed flex items-start gap-1.5">
                  <Quote size={12} className="text-amber-500/60 shrink-0 mt-0.5" />
                  <span>{av.comentario}</span>
                </p>
              ) : null}

              {av.tags && av.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {av.tags.slice(0, 3).map((tag, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-200"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {av.resposta_oficina && (
                <div className="p-2.5 rounded-lg bg-graphite-950 border border-graphite-800 text-[11px] text-vapor-300 space-y-0.5">
                  <span className="text-[10px] font-bold text-amber-400 flex items-center gap-1">
                    <MessageSquare size={10} />
                    Resposta da oficina
                  </span>
                  <p>{av.resposta_oficina}</p>
                </div>
              )}
            </div>

            <div className="pt-2.5 border-t border-graphite-800/80 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-vapor-100 truncate">{av.nome_exibicao}</span>
                {av.veiculo_exibicao && (
                  <span className="text-[11px] text-vapor-400 flex items-center gap-1 shrink-0">
                    <Car size={11} className="text-amber-400" />
                    {av.veiculo_exibicao}
                  </span>
                )}
              </div>
              {av.servicos_nomes && av.servicos_nomes.length > 0 && (
                <p className="text-[10px] text-vapor-400 truncate">
                  Serviço: {av.servicos_nomes.join(' • ')}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
