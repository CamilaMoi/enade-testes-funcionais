/*
  Warnings:

  - You are about to drop the `health_check` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateEnum
CREATE TYPE "tipo_usuario" AS ENUM ('aluno', 'professor');

-- CreateEnum
CREATE TYPE "status_inscricao" AS ENUM ('ativa', 'cancelada');

-- CreateEnum
CREATE TYPE "tipo_questao" AS ENUM ('multipla_escolha');

-- CreateEnum
CREATE TYPE "status_prova" AS ENUM ('rascunho', 'publicada', 'encerrada');

-- CreateEnum
CREATE TYPE "status_tentativa" AS ENUM ('em_andamento', 'entregue');

-- DropTable
DROP TABLE "health_check";

-- CreateTable
CREATE TABLE "curso" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,

    CONSTRAINT "curso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "curso_oferta" (
    "id" SERIAL NOT NULL,
    "curso_id" INTEGER NOT NULL,
    "turno" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,

    CONSTRAINT "curso_oferta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "materia" (
    "id" SERIAL NOT NULL,
    "curso_id" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,

    CONSTRAINT "materia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuario" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "senha_hash" TEXT NOT NULL,
    "foto_url" TEXT,
    "tipo" "tipo_usuario" NOT NULL,

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aluno" (
    "usuario_id" INTEGER NOT NULL,
    "matricula" TEXT NOT NULL,
    "curso_oferta_id" INTEGER NOT NULL,

    CONSTRAINT "aluno_pkey" PRIMARY KEY ("usuario_id")
);

-- CreateTable
CREATE TABLE "professor" (
    "usuario_id" INTEGER NOT NULL,

    CONSTRAINT "professor_pkey" PRIMARY KEY ("usuario_id")
);

-- CreateTable
CREATE TABLE "turma" (
    "id" SERIAL NOT NULL,
    "materia_id" INTEGER NOT NULL,
    "professor_id" INTEGER NOT NULL,
    "codigo_convite" TEXT NOT NULL,
    "periodo" TEXT NOT NULL,
    "criada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "turma_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inscricao" (
    "id" SERIAL NOT NULL,
    "aluno_id" INTEGER NOT NULL,
    "turma_id" INTEGER NOT NULL,
    "status" "status_inscricao" NOT NULL DEFAULT 'ativa',
    "inscrito_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inscricao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assunto" (
    "id" SERIAL NOT NULL,
    "curso_id" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,

    CONSTRAINT "assunto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questao" (
    "id" SERIAL NOT NULL,
    "assunto_id" INTEGER NOT NULL,
    "enunciado" TEXT NOT NULL,
    "tipo" "tipo_questao" NOT NULL DEFAULT 'multipla_escolha',
    "fonte" TEXT,
    "criada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "questao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alternativa" (
    "id" SERIAL NOT NULL,
    "questao_id" INTEGER NOT NULL,
    "ordem" INTEGER NOT NULL,
    "texto" TEXT NOT NULL,
    "correta" BOOLEAN NOT NULL,
    "justificativa" TEXT NOT NULL,

    CONSTRAINT "alternativa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prova" (
    "id" SERIAL NOT NULL,
    "turma_id" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "prazo" TIMESTAMPTZ NOT NULL,
    "duracao_min" INTEGER NOT NULL,
    "total_questoes" INTEGER NOT NULL,
    "permitir_repetidas" BOOLEAN NOT NULL DEFAULT false,
    "status" "status_prova" NOT NULL DEFAULT 'rascunho',
    "criada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prova_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prova_assunto" (
    "id" SERIAL NOT NULL,
    "prova_id" INTEGER NOT NULL,
    "assunto_id" INTEGER NOT NULL,
    "quantidade" INTEGER NOT NULL,

    CONSTRAINT "prova_assunto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prova_questao" (
    "id" SERIAL NOT NULL,
    "prova_id" INTEGER NOT NULL,
    "questao_id" INTEGER NOT NULL,
    "ordem" INTEGER NOT NULL,

    CONSTRAINT "prova_questao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tentativa" (
    "id" SERIAL NOT NULL,
    "prova_id" INTEGER NOT NULL,
    "aluno_id" INTEGER NOT NULL,
    "iniciada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entregue_em" TIMESTAMPTZ,
    "status" "status_tentativa" NOT NULL DEFAULT 'em_andamento',
    "nota" DECIMAL(5,2),

    CONSTRAINT "tentativa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resposta" (
    "id" SERIAL NOT NULL,
    "tentativa_id" INTEGER NOT NULL,
    "questao_id" INTEGER NOT NULL,
    "alternativa_id" INTEGER,
    "respondida_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resposta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material" (
    "id" SERIAL NOT NULL,
    "turma_id" INTEGER NOT NULL,
    "assunto_id" INTEGER,
    "titulo" TEXT NOT NULL,
    "arquivo_url" TEXT NOT NULL,
    "enviado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "curso_oferta_codigo_key" ON "curso_oferta"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_email_key" ON "usuario"("email");

-- CreateIndex
CREATE UNIQUE INDEX "aluno_matricula_key" ON "aluno"("matricula");

-- CreateIndex
CREATE UNIQUE INDEX "turma_codigo_convite_key" ON "turma"("codigo_convite");

-- CreateIndex
CREATE UNIQUE INDEX "inscricao_aluno_id_turma_id_key" ON "inscricao"("aluno_id", "turma_id");

-- CreateIndex
CREATE UNIQUE INDEX "assunto_curso_id_nome_key" ON "assunto"("curso_id", "nome");

-- CreateIndex
CREATE INDEX "questao_assunto_id_idx" ON "questao"("assunto_id");

-- CreateIndex
CREATE INDEX "prova_turma_id_status_idx" ON "prova"("turma_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "prova_assunto_prova_id_assunto_id_key" ON "prova_assunto"("prova_id", "assunto_id");

-- CreateIndex
CREATE UNIQUE INDEX "prova_questao_prova_id_questao_id_key" ON "prova_questao"("prova_id", "questao_id");

-- CreateIndex
CREATE UNIQUE INDEX "tentativa_prova_id_aluno_id_key" ON "tentativa"("prova_id", "aluno_id");

-- CreateIndex
CREATE UNIQUE INDEX "resposta_tentativa_id_questao_id_key" ON "resposta"("tentativa_id", "questao_id");

-- AddForeignKey
ALTER TABLE "curso_oferta" ADD CONSTRAINT "curso_oferta_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "curso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "materia" ADD CONSTRAINT "materia_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "curso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aluno" ADD CONSTRAINT "aluno_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aluno" ADD CONSTRAINT "aluno_curso_oferta_id_fkey" FOREIGN KEY ("curso_oferta_id") REFERENCES "curso_oferta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "professor" ADD CONSTRAINT "professor_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turma" ADD CONSTRAINT "turma_materia_id_fkey" FOREIGN KEY ("materia_id") REFERENCES "materia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turma" ADD CONSTRAINT "turma_professor_id_fkey" FOREIGN KEY ("professor_id") REFERENCES "professor"("usuario_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inscricao" ADD CONSTRAINT "inscricao_aluno_id_fkey" FOREIGN KEY ("aluno_id") REFERENCES "aluno"("usuario_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inscricao" ADD CONSTRAINT "inscricao_turma_id_fkey" FOREIGN KEY ("turma_id") REFERENCES "turma"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assunto" ADD CONSTRAINT "assunto_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "curso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questao" ADD CONSTRAINT "questao_assunto_id_fkey" FOREIGN KEY ("assunto_id") REFERENCES "assunto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alternativa" ADD CONSTRAINT "alternativa_questao_id_fkey" FOREIGN KEY ("questao_id") REFERENCES "questao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prova" ADD CONSTRAINT "prova_turma_id_fkey" FOREIGN KEY ("turma_id") REFERENCES "turma"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prova_assunto" ADD CONSTRAINT "prova_assunto_prova_id_fkey" FOREIGN KEY ("prova_id") REFERENCES "prova"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prova_assunto" ADD CONSTRAINT "prova_assunto_assunto_id_fkey" FOREIGN KEY ("assunto_id") REFERENCES "assunto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prova_questao" ADD CONSTRAINT "prova_questao_prova_id_fkey" FOREIGN KEY ("prova_id") REFERENCES "prova"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prova_questao" ADD CONSTRAINT "prova_questao_questao_id_fkey" FOREIGN KEY ("questao_id") REFERENCES "questao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tentativa" ADD CONSTRAINT "tentativa_prova_id_fkey" FOREIGN KEY ("prova_id") REFERENCES "prova"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tentativa" ADD CONSTRAINT "tentativa_aluno_id_fkey" FOREIGN KEY ("aluno_id") REFERENCES "aluno"("usuario_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resposta" ADD CONSTRAINT "resposta_tentativa_id_fkey" FOREIGN KEY ("tentativa_id") REFERENCES "tentativa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resposta" ADD CONSTRAINT "resposta_questao_id_fkey" FOREIGN KEY ("questao_id") REFERENCES "questao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resposta" ADD CONSTRAINT "resposta_alternativa_id_fkey" FOREIGN KEY ("alternativa_id") REFERENCES "alternativa"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material" ADD CONSTRAINT "material_turma_id_fkey" FOREIGN KEY ("turma_id") REFERENCES "turma"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material" ADD CONSTRAINT "material_assunto_id_fkey" FOREIGN KEY ("assunto_id") REFERENCES "assunto"("id") ON DELETE SET NULL ON UPDATE CASCADE;
