-- AlterEnum
ALTER TYPE "tipo_questao" ADD VALUE 'discursiva';

-- AlterTable
ALTER TABLE "questao" ADD COLUMN     "imagem_url" TEXT,
ADD COLUMN     "resposta_esperada" TEXT;

-- AlterTable
ALTER TABLE "resposta" ADD COLUMN     "comentario_professor" TEXT,
ADD COLUMN     "corrigida_em" TIMESTAMPTZ,
ADD COLUMN     "nota_manual" DECIMAL(5,2),
ADD COLUMN     "texto" TEXT;
