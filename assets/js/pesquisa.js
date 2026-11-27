document.addEventListener("DOMContentLoaded", async function() {

    const estado = document.getElementById("estado");
    const cidade = document.getElementById("cidade");
    const botao = document.getElementById("botaoPesquisar");
    const mensagem = document.getElementById("mensagemPesquisa");
    const lista = document.getElementById("listaResultados");
    const tituloMapa = document.getElementById("tituloMapa");

    const API_UBS =
    "https://apidadosabertos.saude.gov.br/assistencia-a-saude/unidade-basicas-de-saude";

    const API_IBGE =
    "https://servicodados.ibge.gov.br/api/v1/localidades";

    let mapa = null;
    let marcadores = null;
    let limiteMunicipio = null;

    // 1. CRIAR O MAPA

    if (typeof L === "undefined") {

        mensagem.textContent =
        "Não foi possível carregar o mapa. Verifique sua conexão.";

        return;

    }

    mapa = L.map("mapa").setView([-14.235, -51.925], 4);

    L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    {
        attribution: "Mapas © Esri",
        maxZoom: 19
    }).addTo(mapa);

    marcadores = L.layerGroup().addTo(mapa);

    setTimeout(function() {
        mapa.invalidateSize();
    }, 500);


    // 2. CARREGAR OS ESTADOS

    try {

        const resposta = await fetch(
            API_IBGE + "/estados?orderBy=nome"
        );

        if (!resposta.ok) {
            throw new Error("Erro ao carregar estados.");
        }

        const estados = await resposta.json();

        estados.forEach(function(item) {

            const opcao = document.createElement("option");

            opcao.value = item.sigla;
            opcao.textContent = item.nome;

            estado.appendChild(opcao);

        });

    } catch (erro) {

        mensagem.textContent =
        "Não foi possível carregar os estados. Verifique sua internet.";

        console.error(erro);

    }


    // 3. CARREGAR MUNICÍPIOS

    estado.addEventListener("change", async function() {

        cidade.innerHTML =
        '<option value="">Carregando municípios...</option>';

        cidade.disabled = true;

        if (!estado.value) {

            cidade.innerHTML =
            '<option value="">Selecione primeiro o estado</option>';

            return;

        }

        try {

            const resposta = await fetch(
                API_IBGE + "/estados/" +
                estado.value + "/municipios?orderBy=nome"
            );

            if (!resposta.ok) {
                throw new Error("Erro ao carregar municípios.");
            }

            const municipios = await resposta.json();

            cidade.innerHTML =
            '<option value="">Selecione o município</option>';

            municipios.forEach(function(item) {

                const opcao = document.createElement("option");

                // Código oficial do município no IBGE
                opcao.value = item.id;

                opcao.textContent = item.nome;

                cidade.appendChild(opcao);

            });

            cidade.disabled = false;

            mensagem.textContent =
            "Agora selecione seu município.";

        } catch (erro) {

            cidade.innerHTML =
            '<option value="">Não foi possível carregar</option>';

            mensagem.textContent =
            "Erro ao carregar os municípios.";

            console.error(erro);

        }

    });


    // 4. NORMALIZAR NOMES

    function normalizar(valor) {

        return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toUpperCase();

    }


    // 5. OBTER DADOS DOS REGISTROS

    function obter(objeto, campos) {

        for (const campo of campos) {

            const chave = Object.keys(objeto).find(
                function(k) {
                    return k.toLowerCase() === campo.toLowerCase();
                }
            );

            if (
                chave &&
                objeto[chave] != null &&
                objeto[chave] !== ""
            ) {

                return objeto[chave];

            }

        }

        return "";

    }


    // 6. ORGANIZAR RESPOSTA DA API

    function extrair(dados) {

        if (Array.isArray(dados)) {
            return dados;
        }

        for (const chave of [
            "data",
            "dados",
            "items",
            "results",
            "resultado",
            "unidades",
            "content"
        ]) {

            if (dados && Array.isArray(dados[chave])) {
                return dados[chave];
            }

        }

        return [];

    }


    // 7. LOCALIZAR MUNICÍPIO PELA MALHA DO IBGE

    async function localizarMunicipio(codigoIBGE) {

        const url =
        "https://servicodados.ibge.gov.br/api/v3/malhas/municipios/" +
        codigoIBGE +
        "?formato=application/vnd.geo+json&qualidade=intermediaria&projecao=4326";

        mensagem.textContent =
        "Localizando município no mapa...";

        const resposta = await fetch(url);

        if (!resposta.ok) {

            throw new Error(
                "Não foi possível obter o mapa do município no IBGE."
            );

        }

        const geometria = await resposta.json();

        if (
            !geometria ||
            !geometria.features ||
            geometria.features.length === 0
        ) {

            throw new Error(
                "O IBGE não retornou os limites deste município."
            );

        }

        if (limiteMunicipio) {

            mapa.removeLayer(limiteMunicipio);

        }

        limiteMunicipio = L.geoJSON(geometria, {

            style: {

                color: "#70449a",
                weight: 3,
                fillColor: "#b99bd3",
                fillOpacity: 0.15

            }

        }).addTo(mapa);

        const limites = limiteMunicipio.getBounds();

        if (!limites.isValid()) {

            throw new Error(
                "Não foi possível identificar a área do município."
            );

        }

        mapa.fitBounds(limites, {

            padding: [25, 25],
            maxZoom: 13

        });

    }


    // 8. CONSULTAR CADASTRO OFICIAL DE UBS

    async function consultarUBS() {

        let todas = [];

        let pagina = 1;

        const limite = 1000;

        while (true) {

            mensagem.textContent =
            "Consultando cadastro oficial. Página " + pagina + "...";

            const url = new URL(API_UBS);

            url.searchParams.set("limit", limite);
            url.searchParams.set("pagina", pagina);

            const resposta = await fetch(url, {

                headers: {
                    "Accept": "application/json"
                }

            });

            if (!resposta.ok) {

                throw new Error(
                    "Erro na API do Ministério da Saúde: HTTP " +
                    resposta.status
                );

            }

            const dados = await resposta.json();

            const registros = extrair(dados);

            if (!registros.length) {
                break;
            }

            todas = todas.concat(registros);

            if (registros.length < limite) {
                break;
            }

            pagina++;

        }

        return todas;

    }


    // 9. PESQUISAR UNIDADES

    async function pesquisar() {

        const uf = estado.value;

        const codigoMunicipio = cidade.value;

        const nomeMunicipio =
        cidade.options[cidade.selectedIndex].text;

        if (!uf || !codigoMunicipio) {

            mensagem.textContent =
            "Selecione o estado e o município.";

            return;

        }

        botao.disabled = true;

        botao.textContent = "Pesquisando...";

        lista.innerHTML = "";

        marcadores.clearLayers();

        tituloMapa.textContent =
        "Mapa de " + nomeMunicipio + " - " + uf;


        // LOCALIZAR O MUNICÍPIO

        try {

            await localizarMunicipio(codigoMunicipio);

        } catch (erro) {

            console.error("Erro de localização:", erro);

            mensagem.textContent =
            "Não foi possível posicionar o município no mapa: " +
            erro.message;

            botao.disabled = false;

            botao.textContent = "Pesquisar UBS";

            return;

        }


        // CONSULTAR AS UBS

        try {

            const registros = await consultarUBS();

            const unidades = registros.filter(function(u) {

                const municipio = obter(u, [

                    "NO_MUNICIPIO",
                    "MUNICIPIO",
                    "NM_MUNICIPIO",
                    "NO_MUNICIPIO_GESTOR"

                ]);

                const estadoRegistro = obter(u, [

                    "SG_UF",
                    "UF",
                    "ESTADO"

                ]);

                return (
                    normalizar(municipio) ===
                    normalizar(nomeMunicipio) &&

                    normalizar(estadoRegistro) ===
                    normalizar(uf)
                );

            });


            if (!unidades.length) {

                mensagem.textContent =
                "Não foram encontradas unidades nos registros consultados.";

                lista.textContent =
                "Nenhuma unidade localizada. A consulta não retornou estabelecimentos para este município.";

                return;

            }


            // EXIBIR UNIDADES

            let pinos = 0;

            unidades.forEach(function(u) {

                const nome = obter(u, [

                    "NO_FANTASIA",
                    "NOME_FANTASIA",
                    "NO_ESTABELECIMENTO",
                    "NOME"

                ]) || "Unidade Básica de Saúde";


                const endereco = obter(u, [

                    "DS_ENDERECO",
                    "NO_LOGRADOURO",
                    "ENDERECO"

                ]) || "Endereço não informado";


                const codigo = obter(u, [

                    "CO_CNES",
                    "CNES"

                ]) || "Não informado";


                const lat = Number(obter(u, [

                    "NU_LATITUDE",
                    "LATITUDE"

                ]));


                const lon = Number(obter(u, [

                    "NU_LONGITUDE",
                    "LONGITUDE"

                ]));


                const card = document.createElement("article");

                card.className = "resultado-card";


                const h3 = document.createElement("h3");

                h3.textContent = nome;


                const p1 = document.createElement("p");

                p1.textContent = "Endereço: " + endereco;


                const p2 = document.createElement("p");

                p2.textContent = "Código CNES: " + codigo;


                card.append(h3, p1, p2);


                if (

                    Number.isFinite(lat) &&
                    Number.isFinite(lon) &&
                    Math.abs(lat) <= 90 &&
                    Math.abs(lon) <= 180 &&
                    (lat !== 0 || lon !== 0)

                ) {

                    const marcador = L.marker([lat, lon])
                    .addTo(marcadores);

                    marcador.bindPopup(
                        "<strong>" + nome +
                        "</strong><br>" + endereco
                    );


                    const ver = document.createElement("button");

                    ver.textContent = "Ver no mapa";

                    ver.onclick = function() {

                        mapa.setView([lat, lon], 17);

                        marcador.openPopup();

                    };

                    card.appendChild(ver);

                    pinos++;

                } else {

                    const aviso = document.createElement("p");

                    aviso.textContent =
                    "Localização não informada no cadastro.";

                    card.appendChild(aviso);

                }

                lista.appendChild(card);

            });


            mensagem.textContent =
            unidades.length + " unidades encontradas. " +
            pinos + " possuem coordenadas para os marcadores.";


        } catch (erro) {

            console.error("Erro na pesquisa:", erro);

            mensagem.textContent =
            "Não foi possível consultar os dados oficiais: " +
            erro.message;

            lista.textContent =
            "A consulta não foi concluída. Nenhum resultado foi inventado.";

        } finally {

            botao.disabled = false;

            botao.textContent = "Pesquisar UBS";

        }

    }


    // 10. AÇÃO DO BOTÃO

    botao.addEventListener("click", pesquisar);

});
